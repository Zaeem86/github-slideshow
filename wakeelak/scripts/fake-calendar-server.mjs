/**
 * Local server that imitates the parts of Google Calendar, Gmail and Microsoft Graph (Outlook) that calendar sync
 * and the email assistant use, for demos and tests without real accounts. Sign-in is approved at once. It is not a full imitation.
 *
 *   node scripts/fake-calendar-server.mjs            (listens on port 4050)
 *   GOOGLE_URL=http://localhost:4050 GOOGLE_CLIENT_ID=fake GOOGLE_CLIENT_SECRET=fake npm run dev   (and the worker)
 *   (MICROSOFT_URL, MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET for Outlook)
 *
 * To act as the calendar's owner:  GET /admin/events?provider=google&account=…
 *   POST /admin/events {provider, account, start, end, title?, free?} · PATCH /admin/events/:id {…, start, end}
 *   DELETE /admin/events/:id · POST /admin/account {email} (who signs in next) · POST /admin/revoke {provider, account}
 * Gmail (GMAIL_SIGN_IN=1): POST /admin/mail {account, raw} delivers a message; GET /admin/mail?account=… shows
 *   {inbox, trash, sent} with their raw text.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export function createFakeCalendar() {
  const state = {
    account: "owner@calendar.test",
    /** Permission the person leaves unticked on the consent screen */
    denyCalendar: false,
    pageSize: 1000,
    calendars: new Map(),
    revoked: new Set(),
    codes: new Map(),
    calls: [],
    mail: new Map(),
  };
  const mailbox = (account) => {
    if (!state.mail.has(account)) state.mail.set(account, { inbox: [], trash: [], sent: [] });
    return state.mail.get(account);
  };
  /** A message arrives in the Gmail inbox. */
  function addMail(account, raw, at = Date.now()) {
    const id = randomUUID().replaceAll("-", "").slice(0, 16);
    mailbox(account).inbox.push({ id, raw, at: Number(at) });
    return id;
  }
  const calendar = (provider, account) => {
    const key = `${provider}:${account}`;
    if (!state.calendars.has(key)) state.calendars.set(key, new Map());
    return state.calendars.get(key);
  };
  const graphTime = (iso) => new Date(iso).toISOString().slice(0, 19) + ".0000000";

  /** An event made by the calendar's owner, in either provider's shape. */
  function addEvent(provider, account, { start, end, title = "Private", free = false }) {
    const id = `own${randomUUID().replaceAll("-", "")}`;
    calendar(provider, account).set(id, provider === "google"
      ? { id, status: "confirmed", summary: title, ...(free ? { transparency: "transparent" } : {}), start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() } }
      : { id, subject: title, showAs: free ? "free" : "busy", isCancelled: false, isAllDay: false, start: { dateTime: graphTime(start), timeZone: "UTC" }, end: { dateTime: graphTime(end), timeZone: "UTC" } });
    return id;
  }
  function moveEvent(provider, account, id, start, end) {
    const e = calendar(provider, account).get(id);
    const at = provider === "google" ? (v) => ({ dateTime: new Date(v).toISOString() }) : (v) => ({ dateTime: graphTime(v), timeZone: "UTC" });
    e.start = at(start);
    e.end = at(end);
  }
  function removeEvent(provider, account, id) {
    const c = calendar(provider, account);
    if (provider === "google") c.get(id).status = "cancelled";
    else c.delete(id);
  }
  /** Events that exist, as {id, title, start, end} */
  const events = (provider, account) => [...calendar(provider, account).values()].filter((e) => e.status !== "cancelled" && e.start.dateTime).map((e) => ({
    id: e.id, title: e.summary ?? e.subject, description: e.description ?? e.body?.content ?? "",
    start: new Date(provider === "google" ? e.start.dateTime : `${e.start.dateTime.slice(0, 19)}Z`).toISOString(),
    end: new Date(provider === "google" ? e.end.dateTime : `${e.end.dateTime.slice(0, 19)}Z`).toISOString(),
  }));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const send = (status, body) => {
      res.writeHead(status, body ? { "content-type": "application/json" } : {});
      res.end(body ? JSON.stringify(body) : undefined);
    };
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const json = () => JSON.parse(raw || "{}");
    state.calls.push(`${req.method} ${url.pathname}`);

    // --- sign-in ---
    if (url.pathname === "/o/oauth2/v2/auth" || url.pathname === "/common/oauth2/v2.0/authorize") {
      const code = randomUUID();
      state.codes.set(code, { account: state.account, scope: url.searchParams.get("scope"), challenge: url.searchParams.get("code_challenge"), redirect: url.searchParams.get("redirect_uri") });
      const to = new URL(url.searchParams.get("redirect_uri"));
      to.searchParams.set("code", code);
      to.searchParams.set("state", url.searchParams.get("state"));
      res.writeHead(302, { location: to.toString() });
      return res.end();
    }
    if (url.pathname === "/token" || url.pathname === "/common/oauth2/v2.0/token") {
      const provider = url.pathname === "/token" ? "google" : "microsoft";
      const p = new URLSearchParams(raw);
      let account, asked;
      if (p.get("grant_type") === "authorization_code") {
        const c = state.codes.get(p.get("code"));
        state.codes.delete(p.get("code"));
        const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
        if (!c || c.challenge !== challenge || c.redirect !== p.get("redirect_uri")) return send(400, { error: "invalid_grant" });
        account = c.account;
        asked = c.scope;
        state.revoked.delete(`${provider}:${account}`);
      } else {
        account = p.get("refresh_token")?.split("|")[1];
        if (!account || state.revoked.has(`${provider}:${account}`)) return send(400, { error: "invalid_grant" });
      }
      const scope = asked ?? (provider === "google" ? "openid email https://www.googleapis.com/auth/calendar.events.owned" : "openid email User.Read Calendars.ReadWrite");
      return send(200, {
        access_token: `at|${account}|${provider}`, expires_in: 3600, refresh_token: `rt|${account}|${randomUUID()}`,
        scope: state.denyCalendar ? "openid email" : scope,
        id_token: `x.${Buffer.from(JSON.stringify({ email: account })).toString("base64url")}.y`,
      });
    }
    if (url.pathname === "/revoke") {
      const account = new URLSearchParams(raw).get("token")?.split("|")[1];
      state.revoked.add(`google:${account}`);
      return send(200, {});
    }

    // --- the owner of the calendar (tests and demos) ---
    if (url.pathname.startsWith("/admin/")) {
      const body = req.method === "GET" ? Object.fromEntries(url.searchParams) : json();
      const { provider = "google", account = state.account } = body;
      const id = url.pathname.split("/")[3];
      if (url.pathname === "/admin/account") { state.account = body.email; return send(200, {}); }
      if (url.pathname === "/admin/revoke") { state.revoked.add(`${provider}:${account}`); return send(200, {}); }
      if (url.pathname === "/admin/mail") {
        if (req.method === "GET") return send(200, mailbox(account));
        return send(200, { id: addMail(account, body.raw, body.at) });
      }
      if (req.method === "GET") return send(200, events(provider, account));
      if (req.method === "POST") return send(200, { id: addEvent(provider, account, body) });
      if (req.method === "PATCH") { moveEvent(provider, account, id, body.start, body.end); return send(200, {}); }
      if (req.method === "DELETE") { removeEvent(provider, account, id); return send(200, {}); }
    }

    // --- APIs ---
    const [, account, provider] = (req.headers.authorization ?? "").split("|");
    if (!account || state.revoked.has(`${provider}:${account}`)) return send(401, { error: "unauthorized" });

    const mail = url.pathname.match(/^\/gmail\/v1\/users\/me\/messages(?:\/([^/]+?))?(\/trash)?$/);
    if (mail) {
      const box = mailbox(account);
      const id = mail[1];
      if (id === "send" && req.method === "POST") {
        const body = json();
        box.sent.push({ id: randomUUID(), raw: Buffer.from(body.raw, "base64url").toString("utf8"), threadId: body.threadId });
        return send(200, {});
      }
      if (!id) {
        const after = Number(url.searchParams.get("q")?.match(/after:(\d+)/)?.[1] ?? 0) * 1000;
        return send(200, { messages: box.inbox.filter((m) => m.at >= after).sort((a, b) => b.at - a.at).map((m) => ({ id: m.id })) });
      }
      const m = box.inbox.find((x) => x.id === id);
      if (!m) return send(404, { error: "not found" });
      if (mail[2]) {
        box.inbox.splice(box.inbox.indexOf(m), 1);
        box.trash.push(m);
        return send(200, {});
      }
      return send(200, { id, threadId: `t${id}`, internalDate: String(m.at), sizeEstimate: m.raw.length, raw: Buffer.from(m.raw).toString("base64url") });
    }
    const cal = calendar(provider, account);

    const g = url.pathname.match(/^\/calendar\/v3\/calendars\/primary\/events(?:\/([^/]+))?$/);
    if (g) {
      const id = g[1] && decodeURIComponent(g[1]);
      if (!id && req.method === "GET") {
        const from = new Date(url.searchParams.get("timeMin")), to = new Date(url.searchParams.get("timeMax"));
        const all = [...cal.values()].filter((e) => e.status !== "cancelled" && new Date(e.end.dateTime ?? e.end.date) > from && new Date(e.start.dateTime ?? e.start.date) < to);
        const at = Number(url.searchParams.get("pageToken") ?? 0);
        return send(200, { items: all.slice(at, at + state.pageSize), ...(at + state.pageSize < all.length ? { nextPageToken: String(at + state.pageSize) } : {}) });
      }
      if (!id && req.method === "POST") {
        const body = json();
        if (cal.has(body.id)) return send(409, { error: "duplicate" });
        cal.set(body.id, body);
        return send(200, body);
      }
      const e = cal.get(id);
      if (!e) return send(404, { error: "not found" });
      if (req.method === "GET") return send(200, e);
      if (req.method === "PATCH") { Object.assign(e, json()); return send(200, e); }
      if (req.method === "DELETE") {
        if (e.status === "cancelled") return send(410, { error: "gone" });
        e.status = "cancelled";
        return send(204);
      }
    }

    if (url.pathname === "/v1.0/me/calendarView") {
      const from = new Date(url.searchParams.get("startDateTime")), to = new Date(url.searchParams.get("endDateTime"));
      const all = [...cal.values()].filter((e) => new Date(`${e.end.dateTime.slice(0, 19)}Z`) > from && new Date(`${e.start.dateTime.slice(0, 19)}Z`) < to);
      const at = Number(url.searchParams.get("$skip") ?? 0);
      const next = new URL(url);
      next.searchParams.set("$skip", String(at + state.pageSize));
      return send(200, { value: all.slice(at, at + state.pageSize), ...(at + state.pageSize < all.length ? { "@odata.nextLink": next.toString() } : {}) });
    }
    const m = url.pathname.match(/^\/v1\.0\/me\/events(?:\/([^/]+))?$/);
    if (m) {
      const id = m[1] && decodeURIComponent(m[1]);
      const times = (b) => ({ ...b, ...(b.start ? { start: { dateTime: `${b.start.dateTime}.0000000`, timeZone: "UTC" } } : {}), ...(b.end ? { end: { dateTime: `${b.end.dateTime}.0000000`, timeZone: "UTC" } } : {}) });
      if (!id && req.method === "POST") {
        const made = { id: `AAMk${randomUUID()}`, isCancelled: false, ...times(json()) };
        cal.set(made.id, made);
        return send(201, made);
      }
      const e = cal.get(id);
      if (!e) return send(404, { error: "not found" });
      if (req.method === "GET") return send(200, e);
      if (req.method === "PATCH") { Object.assign(e, times(json())); return send(200, e); }
      if (req.method === "DELETE") { cal.delete(id); return send(204); }
    }
    send(404, { error: "unknown path" });
  });

  return { server, state, addEvent, moveEvent, removeEvent, events, addMail, mailbox };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.PORT ?? 4050);
  createFakeCalendar().server.listen(port, () => console.log(`fake calendar APIs on http://localhost:${port}`));
}
