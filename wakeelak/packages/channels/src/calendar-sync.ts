/**
 * Two-way sync between appointments and connected Google or Outlook calendars:
 *  - appointments appear as events, and changes and cancellations made here follow them;
 *  - moving or deleting such an event in the calendar moves or cancels the appointment;
 *  - the member's other events block booking (only their start and end are stored).
 * The background worker calls processCalendarSync every minute; each calendar is synced every two minutes.
 * It compares both sides each time, so a failed run is simply repaired by the next one.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";
import {
  ACTIVE_STATUSES, BookingNotFoundError, cancelAppointment, entitlements, rescheduleAppointment, SlotUnavailableError, zonedTime,
} from "@wakeelak/agent";
import { appointments, businesses, businessHours, calendarBusy, calendarConnections, calendarLinks, customers, db, lockPool, services, users, type Business, emailAccounts } from "@wakeelak/db";
import { msg, toLocale, translator } from "@wakeelak/i18n";
import {
  authorizeUrl, CalendarAuthError, createEvent, deleteEvent, exchangeCode, getEvent, grantedCalendar, listEvents, providerConfigured, refreshAccess,
  revokeToken, updateEvent, type EventInput, type ExternalEvent, type Provider,
} from "./calendar-api";
import { decryptSecret, encryptSecret } from "./crypto";

export type CalendarConnection = typeof calendarConnections.$inferSelect;

/** How far ahead appointments are written and busy times are read. */
export const SYNC_AHEAD_DAYS = 120;
const STATE_MS = 10 * 60_000;
const intervalMs = () => Number(process.env.CALENDAR_SYNC_SECONDS ?? 120) * 1000;

// --- connecting ---

type State = { userId: string; provider: Provider; verifier: string; exp: number };

/** Where to send the member to allow access. The state is encrypted, so nothing needs to be stored meanwhile. */
export function calendarSignInUrl(provider: Provider, userId: string, redirectUri: string, now = Date.now()) {
  const verifier = randomBytes(32).toString("base64url");
  const state = Buffer.from(encryptSecret(JSON.stringify({ userId, provider, verifier, exp: now + STATE_MS } satisfies State))).toString("base64url");
  return authorizeUrl(provider, { redirectUri, state, challenge: createHash("sha256").update(verifier).digest("base64url") });
}

function readState(state: string, now: number): State | null {
  try {
    const s = JSON.parse(decryptSecret(Buffer.from(state, "base64url").toString("utf8"))) as State;
    return s.exp > now ? s : null;
  } catch {
    return null;
  }
}

export type ConnectResult = { ok: true; connectionId: string } | { ok: false; why: "state" | "permission" | "taken" | "failed" };

/** Finishes the sign-in. `userId` is the signed-in member, who must be the one who started it. */
export async function connectCalendar(o: { provider: Provider; code: string; state: string; userId: string; redirectUri: string; now?: number }): Promise<ConnectResult> {
  const s = readState(o.state, o.now ?? Date.now());
  if (!s || s.userId !== o.userId || s.provider !== o.provider || !providerConfigured(o.provider)) return { ok: false, why: "state" };
  const [user] = await db.select({ businessId: users.businessId }).from(users).where(eq(users.id, o.userId)).limit(1);
  if (!user) return { ok: false, why: "state" };
  let tokens;
  try {
    tokens = await exchangeCode(o.provider, { code: o.code, redirectUri: o.redirectUri, verifier: s.verifier });
  } catch (e) {
    console.error("[calendar] sign-in:", (e as Error).message);
    return { ok: false, why: "failed" };
  }
  if (!grantedCalendar(o.provider, tokens.scope)) return { ok: false, why: "permission" };
  if (!tokens.refreshToken || !tokens.account) return { ok: false, why: "failed" };
  // two members syncing one calendar would undo each other's events
  const [other] = await db.select({ id: calendarConnections.id }).from(calendarConnections).where(and(
    eq(calendarConnections.businessId, user.businessId), eq(calendarConnections.provider, o.provider),
    eq(calendarConnections.account, tokens.account), ne(calendarConnections.userId, o.userId),
  )).limit(1);
  if (other) return { ok: false, why: "taken" };
  const values = {
    businessId: user.businessId, userId: o.userId, provider: o.provider, account: tokens.account,
    refreshToken: encryptSecret(tokens.refreshToken), accessToken: encryptSecret(tokens.accessToken),
    accessExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000), status: "ok" as const, notice: null, lastAttemptAt: null,
  };
  // one calendar per member: a different account or provider replaces the old one
  const [old] = await db.select().from(calendarConnections).where(eq(calendarConnections.userId, o.userId)).limit(1);
  if (old && (old.provider !== o.provider || old.account !== tokens.account)) await disconnectCalendar(old.businessId, old.id);
  const [c] = await db.insert(calendarConnections).values(values)
    .onConflictDoUpdate({ target: calendarConnections.userId, set: values }).returning({ id: calendarConnections.id });
  return { ok: true, connectionId: c.id };
}

/** Removes the connection, and the upcoming events Wakeelak put in that calendar (as far as access still allows). */
export async function disconnectCalendar(businessId: string, connectionId: string, now = new Date()): Promise<boolean> {
  return locked(connectionId, true, async () => {
    const [c] = await db.select().from(calendarConnections)
      .where(and(eq(calendarConnections.id, connectionId), eq(calendarConnections.businessId, businessId))).limit(1);
    if (!c) return false;
    try {
      const token = await accessToken(c, now);
      const ours = await db.select({ externalId: calendarLinks.externalId }).from(calendarLinks)
        .where(and(eq(calendarLinks.connectionId, c.id), eq(calendarLinks.detached, false), gt(calendarLinks.endsAt, now)));
      for (const l of ours) await deleteEvent(c.provider, token, l.externalId);
      await revokeGrant(c);
    } catch (e) {
      console.error("[calendar] disconnect:", (e as Error).message);
    }
    await db.delete(calendarConnections).where(eq(calendarConnections.id, c.id));
    return true;
  }).then((r) => r ?? false);
}

/** Withdraws access for members (or a whole business) about to be deleted. Their calendars keep the events. */
async function revokeGrant(c: { provider: Provider; account: string | null; refreshToken: string }) {
  // revoking at Google withdraws every permission of that account, the connected mailbox's too
  const [mailbox] = c.provider === "google" && c.account ? await db.select({ id: emailAccounts.id }).from(emailAccounts)
    .where(and(eq(emailAccounts.provider, "gmail"), eq(emailAccounts.address, c.account.toLowerCase()))).limit(1) : [];
  if (!mailbox) await revokeToken(c.provider, decryptSecret(c.refreshToken));
}

export async function revokeCalendars(o: { businessId: string; userId?: string }) {
  const list = await db.select().from(calendarConnections)
    .where(and(eq(calendarConnections.businessId, o.businessId), o.userId ? eq(calendarConnections.userId, o.userId) : undefined));
  for (const c of list) {
    try {
      await revokeGrant(c);
    } catch (e) {
      console.error("[calendar] revoke:", (e as Error).message);
    }
  }
}

// --- syncing ---

/** One sync per calendar at a time, across the worker and the web app. Returns null if it is busy. */
async function locked<R>(connectionId: string, wait: boolean, fn: () => Promise<R>): Promise<R | null> {
  const conn = await lockPool.connect();
  try {
    const key = `calendar:${connectionId}`;
    const { rows } = await conn.query(wait ? "select pg_advisory_lock(hashtext($1)), true as ok" : "select pg_try_advisory_lock(hashtext($1)) as ok", [key]);
    if (!rows[0].ok) return null;
    try {
      return await fn();
    } finally {
      await conn.query("select pg_advisory_unlock(hashtext($1))", [key]);
    }
  } finally {
    conn.release();
  }
}

async function accessToken(c: CalendarConnection, now: Date): Promise<string> {
  if (c.accessToken && c.accessExpiresAt && c.accessExpiresAt.getTime() > now.getTime() + 60_000) return decryptSecret(c.accessToken);
  const t = await refreshAccess(c.provider, decryptSecret(c.refreshToken));
  await db.update(calendarConnections).set({
    accessToken: encryptSecret(t.accessToken), accessExpiresAt: new Date(now.getTime() + t.expiresIn * 1000),
    // Microsoft replaces the refresh token as it goes
    ...(t.refreshToken ? { refreshToken: encryptSecret(t.refreshToken) } : {}),
  }).where(eq(calendarConnections.id, c.id));
  return t.accessToken;
}

/** True if the member takes appointments themselves (has working hours of their own). */
export async function takesAppointments(userId: string): Promise<boolean> {
  const [h] = await db.select({ id: businessHours.id }).from(businessHours).where(eq(businessHours.staffId, userId)).limit(1);
  return !!h;
}

export type SyncResult = "ok" | "skipped" | "reconnect" | "failed";

export async function syncConnection(connectionId: string, now = new Date()): Promise<SyncResult> {
  const result = await locked(connectionId, false, async (): Promise<SyncResult> => {
    const [c] = await db.select().from(calendarConnections).where(eq(calendarConnections.id, connectionId)).limit(1);
    if (!c) return "skipped";
    const [b] = await db.select().from(businesses).where(eq(businesses.id, c.businessId)).limit(1);
    const set = (v: Partial<typeof calendarConnections.$inferInsert>) =>
      db.update(calendarConnections).set({ lastAttemptAt: now, ...v }).where(eq(calendarConnections.id, c.id));
    if (!entitlements(b, now).features.has("booking")) {
      await db.delete(calendarBusy).where(eq(calendarBusy.connectionId, c.id));
      await set({ notice: msg("sync.noticePlan") });
      return "skipped";
    }
    try {
      const notice = await reconcile(c, b, await accessToken(c, now), now);
      await set({ status: "ok", notice, lastSyncedAt: now });
      return "ok";
    } catch (e) {
      if (e instanceof CalendarAuthError) {
        // access is gone, so is our right to keep what we read
        await db.delete(calendarBusy).where(eq(calendarBusy.connectionId, c.id));
        await set({ status: "reconnect", notice: msg("sync.noticeReconnect"), accessToken: null });
        return "reconnect";
      }
      console.error(`[calendar] ${c.id}:`, (e as Error).message);
      await set({ status: "error", notice: msg("sync.noticeError") });
      return "failed";
    }
  });
  return result ?? "skipped";
}

/** Brings one calendar and the appointments into line. Returns a notice for the member, or null. */
async function reconcile(c: CalendarConnection, b: Business, token: string, now: Date): Promise<string | null> {
  const tz = b.timezone;
  const dayStart = (date: string) => zonedTime(date, "00:00", tz);
  const from = new Date(now.getTime() - 86_400_000), to = new Date(now.getTime() + SYNC_AHEAD_DAYS * 86_400_000);
  const own = await takesAppointments(c.userId);
  const events = await listEvents(c.provider, token, from, to, dayStart);
  const byId = new Map(events.map((e) => [e.id, e]));
  let notice: string | null = null;

  const columns = {
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status, staffId: appointments.staffId,
    notes: appointments.notes, customer: customers.name, phone: customers.phone, service: services.name, staff: users.name,
  };
  const appointmentRows = (where: ReturnType<typeof and>) => db.select(columns).from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(users, eq(users.id, appointments.staffId))
    .where(and(eq(appointments.businessId, c.businessId), where));

  const t = translator(toLocale(b.locale));
  type Row = Awaited<ReturnType<typeof appointmentRows>>[number];
  const eventFor = (a: Row): EventInput => ({
    appointmentId: a.id,
    title: `${a.service ?? t("ics.appointment")} — ${a.customer ?? t("home.customer")}`,
    description: [a.staff && t("ics.with", { name: a.staff }), a.phone && t("ics.phone", { phone: a.phone }), a.notes].filter(Boolean).join("\n"),
    startsAt: a.startsAt, endsAt: a.endsAt, tentative: a.status === "pending",
  });
  /** A member who takes appointments gets their own; anyone else's calendar is the business's and gets all. */
  const belongs = (a: Row) => !own || a.staffId === c.userId;
  const live = (a: Row) => (ACTIVE_STATUSES as readonly string[]).includes(a.status) && a.endsAt > now;
  const sameTime = (x: { startsAt: Date; endsAt: Date }, y: { startsAt: Date; endsAt: Date }) =>
    x.startsAt.getTime() === y.startsAt.getTime() && x.endsAt.getTime() === y.endsAt.getTime();
  const saveLink = (id: string, v: Partial<typeof calendarLinks.$inferInsert>) => db.update(calendarLinks).set(v).where(eq(calendarLinks.id, id));

  // events we created whose link is missing (a run that stopped half way)
  const tagged = events.filter((e) => e.appointmentId);
  const known = tagged.length ? await appointmentRows(inArray(appointments.id, tagged.map((e) => e.appointmentId!))) : [];
  const knownIds = new Set(known.map((a) => a.id));
  let links = await db.select().from(calendarLinks).where(eq(calendarLinks.connectionId, c.id));
  for (const e of tagged) {
    const a = known.find((x) => x.id === e.appointmentId);
    if (!a || !live(a) || !belongs(a) || links.some((l) => l.appointmentId === a.id)) continue;
    const [l] = await db.insert(calendarLinks).values({ businessId: c.businessId, connectionId: c.id, appointmentId: e.appointmentId!, externalId: e.id, startsAt: e.startsAt, endsAt: e.endsAt })
      .onConflictDoNothing().returning();
    if (l) links = [...links, l];
  }

  // Everything else that takes time blocks booking; appointments already do. Saved before anything is written
  // to the calendar, so that one event the provider rejects never leaves the busy times out of date.
  const ours = new Set(links.map((l) => l.externalId));
  const blocks = events.filter((e) => e.busy && !ours.has(e.id) && !knownIds.has(e.appointmentId ?? "") && e.endsAt > e.startsAt);
  await db.transaction(async (tx) => {
    await tx.delete(calendarBusy).where(eq(calendarBusy.connectionId, c.id));
    for (let i = 0; i < blocks.length; i += 500) {
      await tx.insert(calendarBusy).values(blocks.slice(i, i + 500).map((e) => ({ businessId: c.businessId, connectionId: c.id, startsAt: e.startsAt, endsAt: e.endsAt })));
    }
  });
  const linked = links.length ? await appointmentRows(inArray(appointments.id, links.map((l) => l.appointmentId))) : [];
  const byAppt = new Map(linked.map((a) => [a.id, a]));
  const removed: { link: (typeof links)[number]; a: Row }[] = [];
  let compared = 0;

  for (const link of links) {
    const a = byAppt.get(link.appointmentId);
    if (!a || link.detached) continue;
    // cancelled here, or handed to someone else: take the event away
    if (a.status === "cancelled" || (live(a) && !belongs(a))) {
      await deleteEvent(c.provider, token, link.externalId);
      await db.delete(calendarLinks).where(eq(calendarLinks.id, link.id));
      continue;
    }
    if (!live(a)) continue; // past visits stay as they are
    compared++;
    // not in the list: deleted, or moved outside the window
    const e: ExternalEvent | null = byId.get(link.externalId) ?? await getEvent(c.provider, token, link.externalId, dayStart);
    if (!sameTime(a, link)) {
      // changed here: the appointment wins
      if (!e || !(await updateEvent(c.provider, token, link.externalId, eventFor(a)))) {
        await saveLink(link.id, { externalId: await createEvent(c.provider, token, eventFor(a)) });
      }
      await saveLink(link.id, { startsAt: a.startsAt, endsAt: a.endsAt });
    } else if (!e) {
      removed.push({ link, a });
    } else if (!sameTime(e, link)) {
      const durationMin = Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000);
      let moved = false;
      if (!e.allDay && durationMin >= 5 && durationMin <= 12 * 60) {
        try {
          await rescheduleAppointment({ businessId: c.businessId, id: a.id, startsAt: e.startsAt, durationMin, staffId: a.staffId, enforceHours: false, now });
          moved = true;
        } catch (err) {
          if (!(err instanceof SlotUnavailableError || err instanceof BookingNotFoundError)) throw err;
        }
      }
      if (moved) {
        await saveLink(link.id, { startsAt: e.startsAt, endsAt: e.endsAt });
      } else {
        // that time is taken: put the event back
        await updateEvent(c.provider, token, link.externalId, eventFor(a));
        notice = msg("sync.noticeMoveRefused");
      }
    }
  }

  // Many events gone at once looks like a cleared calendar, not like cancellations: keep the appointments
  if (removed.length > 3 && removed.length > compared / 2) {
    await db.update(calendarLinks).set({ detached: true }).where(inArray(calendarLinks.id, removed.map((r) => r.link.id)));
    notice = msg("sync.noticeMassDelete");
  } else {
    for (const { link, a } of removed) {
      await cancelAppointment({ businessId: c.businessId, id: a.id, note: msg("note.cancelledInCalendar") })
        .catch((err) => { if (!(err instanceof BookingNotFoundError)) throw err; });
      await db.delete(calendarLinks).where(eq(calendarLinks.id, link.id));
    }
  }

  // appointments that have no event yet
  const linkedIds = new Set(links.map((l) => l.appointmentId));
  const upcoming = await appointmentRows(and(
    inArray(appointments.status, [...ACTIVE_STATUSES]), gt(appointments.endsAt, now), lt(appointments.startsAt, to),
    own ? eq(appointments.staffId, c.userId) : undefined,
  ));
  for (const a of upcoming) {
    if (linkedIds.has(a.id)) continue;
    const externalId = await createEvent(c.provider, token, eventFor(a));
    await db.insert(calendarLinks).values({ businessId: c.businessId, connectionId: c.id, appointmentId: a.id, externalId, startsAt: a.startsAt, endsAt: a.endsAt }).onConflictDoNothing();
  }

  await db.delete(calendarLinks).where(and(eq(calendarLinks.connectionId, c.id), lt(calendarLinks.endsAt, new Date(now.getTime() - 30 * 86_400_000))));
  return notice;
}

/** Syncs the calendars that are due. Those waiting to be connected again are left alone. */
export async function processCalendarSync(now = new Date(), only?: string[]) {
  const due = await db.select({ id: calendarConnections.id }).from(calendarConnections).where(and(
    ne(calendarConnections.status, "reconnect"),
    or(isNull(calendarConnections.lastAttemptAt), lt(calendarConnections.lastAttemptAt, new Date(now.getTime() - intervalMs()))),
    only ? inArray(calendarConnections.businessId, only) : undefined,
  ));
  const run = { ok: 0, skipped: 0, reconnect: 0, failed: 0 };
  // two at a time: each holds a database connection while it talks to the provider
  for (let i = 0; i < due.length; i += 2) {
    const results = await Promise.all(due.slice(i, i + 2).map((c) => syncConnection(c.id, now).catch((e) => {
      console.error("[calendar]", (e as Error).message);
      return "failed" as const;
    })));
    for (const r of results) run[r]++;
  }
  return run;
}
