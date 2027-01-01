/**
 * Google Calendar and Microsoft Graph (Outlook) over REST: sign-in (OAuth 2.0 with PKCE) and the few calendar
 * calls the sync needs. Only the member's main calendar is used.
 * GOOGLE_URL and MICROSOFT_URL point every call at a local stand-in (scripts/fake-calendar-server.mjs) for tests.
 */
export type Provider = "google" | "microsoft";
export const PROVIDERS: Provider[] = ["google", "microsoft"];

export type ExternalEvent = {
  id: string;
  /** The appointment this event was created for, if Wakeelak created it */
  appointmentId: string | null;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  /** Takes the member's time (not marked free, not declined) */
  busy: boolean;
};
export type EventInput = { appointmentId: string; title: string; description: string; startsAt: Date; endsAt: Date; tentative: boolean };
export type Tokens = { accessToken: string; expiresIn: number; refreshToken?: string; account: string | null; scope: string };

/** Access was withdrawn or has expired: the member has to connect again. */
export class CalendarAuthError extends Error {}
export class CalendarApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const env = (p: Provider) => (p === "google"
  ? { id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET, base: process.env.GOOGLE_URL }
  : { id: process.env.MICROSOFT_CLIENT_ID, secret: process.env.MICROSOFT_CLIENT_SECRET, base: process.env.MICROSOFT_URL });

export const providerConfigured = (p: Provider) => !!(env(p).id && env(p).secret && process.env.ENCRYPTION_KEY);

const HOSTS = {
  google: { auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", api: "https://www.googleapis.com/calendar/v3/calendars/primary/events" },
  microsoft: { auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", api: "https://graph.microsoft.com/v1.0/me" },
};
function url(p: Provider, kind: "auth" | "token" | "api"): string {
  const base = env(p).base;
  return base ? base.replace(/\/$/, "") + new URL(HOSTS[p][kind]).pathname : HOSTS[p][kind];
}

const SCOPES: Record<Provider, string> = {
  // only calendars the member owns: all the sync needs, as it works on the main one
  google: "openid email https://www.googleapis.com/auth/calendar.events.owned",
  microsoft: "openid email offline_access User.Read Calendars.ReadWrite",
};
/** The permission the sync cannot work without (Google lets people untick it). */
export const grantedCalendar = (p: Provider, scope: string) => (p === "google" ? scope.includes("/auth/calendar.events.owned") : /calendars\.readwrite/i.test(scope));

export function authorizeUrl(p: Provider, o: { redirectUri: string; state: string; challenge: string; scope?: string }): string {
  const q = new URLSearchParams({
    client_id: env(p).id!, redirect_uri: o.redirectUri, response_type: "code", scope: o.scope ?? SCOPES[p], state: o.state,
    code_challenge: o.challenge, code_challenge_method: "S256",
    // a refresh token, every time the member connects
    ...(p === "google" ? { access_type: "offline", prompt: "consent" } : { response_mode: "query", prompt: "select_account" }),
  });
  return `${url(p, "auth")}?${q}`;
}

/** Email from the ID token. It came straight from the provider over TLS, so it isn't verified again. */
function emailFrom(idToken: unknown): string | null {
  try {
    const c = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8")) as { email?: string; preferred_username?: string };
    return c.email ?? c.preferred_username ?? null;
  } catch {
    return null;
  }
}

const TIMEOUT_MS = 15_000;

async function tokenRequest(p: Provider, params: Record<string, string>): Promise<Tokens> {
  const res = await fetch(url(p, "token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env(p).id!, client_secret: env(p).secret!, ...params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (body.error === "invalid_grant" || body.error === "interaction_required") throw new CalendarAuthError(String(body.error));
    throw new CalendarApiError(res.status, `${p} sign-in: ${String(body.error ?? res.status)}`);
  }
  return {
    accessToken: String(body.access_token), expiresIn: Number(body.expires_in ?? 3600),
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : undefined,
    account: emailFrom(body.id_token), scope: String(body.scope ?? ""),
  };
}

export const exchangeCode = (p: Provider, o: { code: string; redirectUri: string; verifier: string }) =>
  tokenRequest(p, { grant_type: "authorization_code", code: o.code, redirect_uri: o.redirectUri, code_verifier: o.verifier });

export const refreshAccess = (p: Provider, refreshToken: string) => tokenRequest(p, { grant_type: "refresh_token", refresh_token: refreshToken });

/** Withdraws the grant where the provider offers it (Microsoft has no such call: members remove it in their account). */
export async function revokeToken(p: Provider, refreshToken: string) {
  if (p !== "google") return;
  const at = env(p).base ? `${env(p).base!.replace(/\/$/, "")}/revoke` : "https://oauth2.googleapis.com/revoke";
  await fetch(at, { method: "POST", body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function api<T>(p: Provider, token: string, method: string, target: string, body?: unknown): Promise<T | null> {
  const res = await fetch(target, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      // times in UTC, and ids that stay the same if an event is moved between folders
      ...(p === "microsoft" ? { Prefer: 'outlook.timezone="UTC", IdType="ImmutableId"' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401) throw new CalendarAuthError("unauthorized");
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new CalendarApiError(res.status, `${p} calendar ${method}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (res.status === 204 ? {} : await res.json()) as T;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type GoogleEvent = {
  id: string; status?: string; transparency?: string; eventType?: string;
  start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  extendedProperties?: { private?: Record<string, string> };
};
type GraphEvent = {
  id: string; showAs?: string; isCancelled?: boolean; isAllDay?: boolean; transactionId?: string;
  start?: { dateTime: string }; end?: { dateTime: string }; responseStatus?: { response?: string };
};

/** Turns a date (all-day events) into the start of that day; the caller knows the business's time zone. */
export type DayStart = (date: string) => Date;

function fromGoogle(e: GoogleEvent, dayStart: DayStart): ExternalEvent | null {
  if (e.status === "cancelled" || !e.start || !e.end) return null;
  const allDay = !e.start.dateTime;
  const appointmentId = e.extendedProperties?.private?.wakeelakId ?? "";
  return {
    id: e.id, appointmentId: UUID.test(appointmentId) ? appointmentId : null, allDay,
    startsAt: allDay ? dayStart(e.start.date!) : new Date(e.start.dateTime!),
    endsAt: allDay ? dayStart(e.end.date!) : new Date(e.end.dateTime!),
    busy: e.transparency !== "transparent" && e.eventType !== "workingLocation" && !e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
  };
}

function fromGraph(e: GraphEvent, dayStart: DayStart): ExternalEvent | null {
  if (e.isCancelled || !e.start || !e.end) return null;
  // "2030-05-07T07:00:00.0000000", in UTC
  const utc = (s: string) => new Date(`${s.slice(0, 23)}Z`);
  const allDay = !!e.isAllDay;
  return {
    id: e.id, appointmentId: UUID.test(e.transactionId ?? "") ? e.transactionId! : null, allDay,
    startsAt: allDay ? dayStart(e.start.dateTime.slice(0, 10)) : utc(e.start.dateTime),
    endsAt: allDay ? dayStart(e.end.dateTime.slice(0, 10)) : utc(e.end.dateTime),
    busy: e.showAs !== "free" && e.showAs !== "workingElsewhere" && e.responseStatus?.response !== "declined",
  };
}

const MAX_PAGES = 40;

/** Every event (recurring ones expanded) that overlaps the window. */
export async function listEvents(p: Provider, token: string, from: Date, to: Date, dayStart: DayStart): Promise<ExternalEvent[]> {
  const out: (ExternalEvent | null)[] = [];
  let next: string | null = p === "google"
    ? `${url(p, "api")}?${new URLSearchParams({ singleEvents: "true", timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: "2500" })}`
    : `${url(p, "api")}/calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: "100", $select: "id,start,end,showAs,isCancelled,isAllDay,responseStatus,transactionId" })}`;
  for (let page = 0; next; page++) {
    // never act on half a calendar: missing events would look deleted and busy times would be lost
    if (page >= MAX_PAGES) throw new CalendarApiError(0, "calendar too large");
    const data: { items?: GoogleEvent[]; nextPageToken?: string; value?: GraphEvent[]; "@odata.nextLink"?: string } | null = await api(p, token, "GET", next);
    if (!data) throw new CalendarApiError(404, "calendar not found");
    if (p === "google") {
      out.push(...(data.items ?? []).map((e) => fromGoogle(e, dayStart)));
      const u: URL = new URL(next);
      if (data.nextPageToken) u.searchParams.set("pageToken", data.nextPageToken);
      next = data.nextPageToken ? u.toString() : null;
    } else {
      out.push(...(data.value ?? []).map((e) => fromGraph(e, dayStart)));
      next = data["@odata.nextLink"] ?? null;
    }
  }
  return out.filter((e) => e !== null);
}

const eventUrl = (p: Provider, id: string) => `${url(p, "api")}${p === "google" ? "" : "/events"}/${encodeURIComponent(id)}`;

/** One event, or null if it was deleted or cancelled. */
export async function getEvent(p: Provider, token: string, id: string, dayStart: DayStart): Promise<ExternalEvent | null> {
  const e = await api<GoogleEvent & GraphEvent>(p, token, "GET", eventUrl(p, id));
  return e ? (p === "google" ? fromGoogle(e, dayStart) : fromGraph(e, dayStart)) : null;
}

function eventBody(p: Provider, e: EventInput) {
  if (p === "google") {
    return {
      summary: e.title, description: e.description, status: e.tentative ? "tentative" : "confirmed",
      start: { dateTime: e.startsAt.toISOString() }, end: { dateTime: e.endsAt.toISOString() },
      extendedProperties: { private: { wakeelakId: e.appointmentId } },
    };
  }
  const at = (d: Date) => ({ dateTime: d.toISOString().slice(0, 19), timeZone: "UTC" });
  return { subject: e.title, body: { contentType: "text", content: e.description }, showAs: e.tentative ? "tentative" : "busy", isAllDay: false, start: at(e.startsAt), end: at(e.endsAt) };
}

/** Creates the appointment's event. Safe to repeat: the same appointment never gets two. */
export async function createEvent(p: Provider, token: string, e: EventInput): Promise<string> {
  if (p === "microsoft") {
    const made = await api<{ id: string }>(p, token, "POST", `${url(p, "api")}/events`, { ...eventBody(p, e), transactionId: e.appointmentId });
    if (!made) throw new CalendarApiError(404, "calendar not found");
    return made.id;
  }
  const id = e.appointmentId.replaceAll("-", ""); // hex is within Google's allowed id characters
  try {
    const made = await api<{ id: string }>(p, token, "POST", url(p, "api"), { id, ...eventBody(p, e) });
    if (!made) throw new CalendarApiError(404, "calendar not found");
  } catch (err) {
    // 409: the id exists (a retry, or an event deleted earlier), so bring it up to date
    if (!(err instanceof CalendarApiError && err.status === 409)) throw err;
    if (!(await updateEvent(p, token, id, e))) throw err;
  }
  return id;
}

/** False if the event no longer exists. */
export async function updateEvent(p: Provider, token: string, id: string, e: EventInput): Promise<boolean> {
  const body = eventBody(p, e);
  // the member may have turned the event into an all-day one: a patch has to clear the date as well
  const patch = p === "google" ? { ...body, start: { ...body.start, date: null }, end: { ...body.end, date: null } } : body;
  return !!(await api(p, token, "PATCH", eventUrl(p, id), patch));
}

export async function deleteEvent(p: Provider, token: string, id: string): Promise<void> {
  await api(p, token, "DELETE", eventUrl(p, id));
}
