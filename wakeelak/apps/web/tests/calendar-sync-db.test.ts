/** Calendar sync against the database and a local stand-in for Google and Microsoft (needs TEST_DATABASE_URL). */
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript helper shared with the local demo
import { createFakeCalendar } from "../../../scripts/fake-calendar-server.mjs";

describe.skipIf(!process.env.TEST_DATABASE_URL)("calendar sync", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  let team: typeof import("@/lib/data/team");
  let hours: typeof import("@/lib/data/hours");
  const fake = createFakeCalendar();
  const TZ = "Europe/Helsinki";
  // a fixed "now" and a day after it, well inside the 120 days that are synced
  const NOW = new Date("2030-05-01T06:00:00Z");
  const D = "2030-05-07";
  const at = (time: string, date = D) => agent.zonedTime(date, time, TZ);
  const REDIRECT = "http://app.test/api/oauth/google/callback";

  beforeAll(async () => {
    await new Promise<void>((r) => fake.server.listen(0, r));
    const base = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
    Object.assign(process.env, {
      GOOGLE_URL: base, GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret",
      MICROSOFT_URL: base, MICROSOFT_CLIENT_ID: "m-id", MICROSOFT_CLIENT_SECRET: "m-secret",
    });
    process.env.ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    accounts = await import("@/lib/data/accounts");
    team = await import("@/lib/data/team");
    hours = await import("@/lib/data/hours");
  });
  afterAll(() => fake.server.close());

  const week = Array.from({ length: 7 }, (_, d) => ({ weekday: d, opens: "09:00", closes: "18:00" }));

  async function business() {
    const { businessId, userId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: TZ, ownerName: "Liisa", email: `${randomUUID()}@t.local`, password: "12345678", locale: "en" });
    await agent.setSubscription(businessId, { plan: "growth", status: "active", currentPeriodEnd: new Date("2031-01-01T00:00:00Z") });
    const [service] = await dbm.db.insert(dbm.services).values({ businessId, name: "Haircut", priceMinor: 3000, durationMin: 30 }).returning();
    const [customer] = await dbm.db.insert(dbm.customers).values({ businessId, name: "Matti", phone: "358401234567" }).returning();
    await hours.setHours(businessId, null, week);
    return { businessId, userId, serviceId: service.id, customerId: customer.id };
  }
  type Biz = Awaited<ReturnType<typeof business>>;
  async function member(businessId: string, name: string, bookable = true) {
    const [u] = await dbm.db.insert(dbm.users).values({ businessId, name, email: `${randomUUID()}@t.local`, passwordHash: "x", role: "staff" }).returning();
    if (bookable) await hours.setHours(businessId, u.id, week);
    return u.id;
  }
  async function signIn(userId: string, account: string, provider: "google" | "microsoft" = "google") {
    fake.state.account = account;
    const redirectUri = REDIRECT.replace("google", provider);
    const res = await fetch(ch.calendarSignInUrl(provider, userId, redirectUri), { redirect: "manual" });
    const back = new URL(res.headers.get("location")!);
    return { provider, code: back.searchParams.get("code")!, state: back.searchParams.get("state")!, userId, redirectUri };
  }
  async function connect(userId: string, provider: "google" | "microsoft" = "google") {
    const account = `${randomUUID()}@calendar.test`;
    const r = await ch.connectCalendar(await signIn(userId, account, provider));
    if (!r.ok) throw new Error(r.why);
    return { id: r.connectionId, account };
  }
  const book = (b: Biz, time: string, staffId: string | null = null) =>
    agent.bookAppointment({ businessId: b.businessId, customerId: b.customerId, serviceId: b.serviceId, startsAt: at(time), staffId, source: "staff", enforceHours: false, now: NOW });
  const appt = async (id: string) => (await dbm.db.select().from(dbm.appointments).where(orm.eq(dbm.appointments.id, id)))[0];
  const connection = async (id: string) => (await dbm.db.select().from(dbm.calendarConnections).where(orm.eq(dbm.calendarConnections.id, id)))[0];
  const busyOf = (id: string) => dbm.db.select().from(dbm.calendarBusy).where(orm.eq(dbm.calendarBusy.connectionId, id));
  const free = async (b: Biz, time: string) => (await agent.availableSlots(b.businessId, 30, D, NOW)).find((s) => s.start.getTime() === at(time).getTime());
  const sync = async (id: string) => expect(await ch.syncConnection(id, NOW)).toBe("ok");
  type Ev = { id: string; title: string; description: string; start: string; end: string };
  const events = (account: string, provider = "google") => (fake.events(provider, account) as Ev[]).sort((a, b) => a.start.localeCompare(b.start));
  const own = (account: string, from: string, to: string, provider = "google", extra: object = {}) =>
    fake.addEvent(provider, account, { start: at(from), end: at(to), title: "Dentist, private", ...extra }) as string;

  it("only the member who started the sign-in can finish it; one account serves one member", async () => {
    const b = await business(), other = await business();
    const s = await signIn(b.userId, "shared@calendar.test");
    expect(await ch.connectCalendar({ ...s, userId: other.userId })).toEqual({ ok: false, why: "state" });
    expect(await ch.connectCalendar({ ...s, state: `${s.state.slice(0, -4)}AAAA` })).toEqual({ ok: false, why: "state" });
    expect(await ch.connectCalendar({ ...s, now: Date.now() + 11 * 60_000 })).toEqual({ ok: false, why: "state" });
    const r = await ch.connectCalendar(s);
    expect(r.ok).toBe(true);
    // tokens are stored encrypted
    expect((await connection((r as { connectionId: string }).connectionId)).refreshToken).toMatch(/^v1:/);

    const colleague = await member(b.businessId, "Anna");
    expect(await ch.connectCalendar(await signIn(colleague, "shared@calendar.test"))).toEqual({ ok: false, why: "taken" });
    fake.state.denyCalendar = true;
    expect(await ch.connectCalendar(await signIn(colleague, "anna@calendar.test"))).toEqual({ ok: false, why: "permission" });
    // the narrowest Google permission that lets the sync work
    const asked = new URL(ch.calendarSignInUrl("google", colleague, "http://localhost:3000/cb")).searchParams.get("scope");
    expect(asked).toBe("openid email https://www.googleapis.com/auth/calendar.events.owned");
    fake.state.denyCalendar = false;
  });

  it("appointments become events; other busy events block booking and only their times are kept", async () => {
    const b = await business();
    const c = await connect(b.userId);
    const a = await book(b, "10:00");
    own(c.account, "12:00", "13:00");
    own(c.account, "14:00", "15:00", "google", { free: true });
    fake.state.pageSize = 1; // the list comes in several pages
    await sync(c.id);
    fake.state.pageSize = 1000;

    const mine = events(c.account).find((e) => e.title === "Haircut — Matti")!;
    expect([mine.start, mine.end]).toEqual([a.startsAt.toISOString(), a.endsAt.toISOString()]);
    expect(mine.description).toContain("358401234567");
    expect((await busyOf(c.id)).map((x) => [x.startsAt, x.endsAt])).toEqual([[at("12:00"), at("13:00")]]);
    expect(Object.keys((await busyOf(c.id))[0]).sort()).toEqual(["businessId", "connectionId", "endsAt", "id", "startsAt"]);
    expect(await free(b, "12:00")).toBeUndefined();
    expect(await free(b, "14:00")).toBeDefined(); // marked free in the calendar
    // the agent is held to it too
    await expect(agent.bookAppointment({ businessId: b.businessId, customerId: b.customerId, serviceId: b.serviceId, startsAt: at("12:30"), source: "agent", enforceHours: true, now: NOW })).rejects.toThrow("slot unavailable");

    // syncing again changes nothing, and a lost link doesn't make a second event
    await sync(c.id);
    await dbm.db.delete(dbm.calendarLinks).where(orm.eq(dbm.calendarLinks.connectionId, c.id));
    await sync(c.id);
    expect(events(c.account).filter((e) => e.title === "Haircut — Matti")).toHaveLength(1);
    expect(await busyOf(c.id)).toHaveLength(1);
  });

  it("a member who takes appointments has their own: their calendar blocks only them", async () => {
    const b = await business();
    const anna = await member(b.businessId, "Anna"), ville = await member(b.businessId, "Ville");
    const c = await connect(anna);
    const his = await book(b, "10:00", ville), hers = await book(b, "10:00", anna);
    own(c.account, "12:00", "13:00");
    await sync(c.id);
    expect(events(c.account).map((e) => e.start).filter((s) => s === his.startsAt.toISOString())).toHaveLength(1);
    expect((await free(b, "12:00"))!.staffIds).toEqual([ville]);

    // handed to a colleague: it leaves her calendar
    await dbm.db.update(dbm.appointments).set({ staffId: ville, startsAt: at("16:00"), endsAt: at("16:30") }).where(orm.eq(dbm.appointments.id, hers.id));
    await sync(c.id);
    expect(events(c.account).map((e) => e.title)).toEqual(["Dentist, private"]);
    expect((await appt(hers.id)).status).toBe("confirmed");

    // the business's own calendar (the owner takes no appointments) blocks everyone and shows everything
    const shop = await connect(b.userId);
    own(shop.account, "15:00", "16:00");
    await sync(shop.id);
    expect(await free(b, "15:00")).toBeUndefined();
    expect(events(shop.account).filter((e) => e.title === "Haircut — Matti")).toHaveLength(2);
  });

  for (const provider of ["google", "microsoft"] as const) {
    it(`${provider}: changes go both ways`, async () => {
      const b = await business();
      const c = await connect(b.userId, provider);
      const a = await book(b, "10:00"), other = await book(b, "11:00");
      await sync(c.id);
      const eventOf = async (id: string) => (await dbm.db.select().from(dbm.calendarLinks).where(orm.and(orm.eq(dbm.calendarLinks.connectionId, c.id), orm.eq(dbm.calendarLinks.appointmentId, id))))[0]?.externalId;
      const ev = await eventOf(a.id);
      const startOf = (id: string) => events(c.account, provider).find((e) => e.id === id)?.start;

      // here → calendar
      await agent.rescheduleAppointment({ businessId: b.businessId, id: a.id, startsAt: at("13:00"), enforceHours: false, now: NOW });
      await sync(c.id);
      expect(startOf(ev)).toBe(at("13:00").toISOString());

      // calendar → here, reminders included
      fake.moveEvent(provider, c.account, ev, at("14:00"), at("14:45"));
      await sync(c.id);
      expect([(await appt(a.id)).startsAt, (await appt(a.id)).endsAt]).toEqual([at("14:00"), at("14:45")]);
      const due = await dbm.db.select().from(dbm.reminders).where(orm.and(orm.eq(dbm.reminders.targetId, a.id), orm.eq(dbm.reminders.template, "appointment_2h")));
      expect(due[0].sendAt).toEqual(at("12:00"));

      // onto another appointment: refused and put back
      fake.moveEvent(provider, c.account, ev, at("11:00"), at("11:30"));
      await sync(c.id);
      expect((await appt(a.id)).startsAt).toEqual(at("14:00"));
      expect(startOf(ev)).toBe(at("14:00").toISOString());
      expect((await connection(c.id)).notice).toContain("sync.noticeMoveRefused");

      // deleted in the calendar → cancelled here
      fake.removeEvent(provider, c.account, ev);
      await sync(c.id);
      expect((await appt(a.id)).status).toBe("cancelled");

      // cancelled here → gone from the calendar
      await agent.cancelAppointment({ businessId: b.businessId, id: other.id });
      await sync(c.id);
      expect(events(c.account, provider)).toEqual([]);

      // busy times, both providers
      own(c.account, "09:00", "10:00", provider);
      await sync(c.id);
      expect(await free(b, "09:00")).toBeUndefined();
    });
  }

  it("all-day events block the day; turning an appointment's event into one is undone", async () => {
    const b = await business();
    const c = await connect(b.userId);
    const a = await book(b, "10:00");
    await sync(c.id);
    const cal = fake.state.calendars.get(`google:${c.account}`)!;
    const [ev] = events(c.account);
    Object.assign(cal.get(ev.id)!, { start: { date: "2030-05-08" }, end: { date: "2030-05-09" } });
    cal.set("holiday", { id: "holiday", status: "confirmed", start: { date: "2030-05-09" }, end: { date: "2030-05-10" } });
    await sync(c.id);
    expect((await appt(a.id)).startsAt).toEqual(a.startsAt);
    expect(events(c.account).find((e) => e.id === ev.id)!.start).toBe(a.startsAt.toISOString());
    expect((await busyOf(c.id)).map((x) => [x.startsAt, x.endsAt])).toEqual([[at("00:00", "2030-05-09"), at("00:00", "2030-05-10")]]);
  });

  it("a calendar cleared all at once doesn't cancel the appointments", async () => {
    const b = await business();
    const c = await connect(b.userId);
    const made = [];
    for (const time of ["10:00", "11:00", "12:00", "13:00"]) made.push(await book(b, time));
    await sync(c.id);
    for (const e of events(c.account)) fake.removeEvent("google", c.account, e.id);
    await sync(c.id);
    for (const a of made) expect((await appt(a.id)).status).toBe("confirmed");
    expect((await connection(c.id)).notice).toContain("sync.noticeMassDelete");
    await sync(c.id);
    expect(events(c.account)).toEqual([]); // and they aren't written back
  });

  it("an outage keeps the busy times; withdrawn access removes them and asks to reconnect", async () => {
    const b = await business();
    const c = await connect(b.userId);
    own(c.account, "12:00", "13:00");
    await sync(c.id);
    const real = process.env.GOOGLE_URL;
    process.env.GOOGLE_URL = "http://127.0.0.1:1";
    expect(await ch.syncConnection(c.id, NOW)).toBe("failed");
    process.env.GOOGLE_URL = real;
    expect([(await connection(c.id)).status, (await busyOf(c.id)).length]).toEqual(["error", 1]);

    fake.state.revoked.add(`google:${c.account}`);
    expect(await ch.syncConnection(c.id, NOW)).toBe("reconnect");
    expect([(await connection(c.id)).status, (await busyOf(c.id)).length]).toEqual(["reconnect", 0]);
    expect((await ch.buildBrief({ id: b.businessId, timezone: TZ }, NOW)).brokenCalendars).toBe(1);
    // the worker leaves it alone until the member signs in again
    expect(await ch.processCalendarSync(NOW, [b.businessId])).toEqual({ ok: 0, skipped: 0, reconnect: 0, failed: 0 });
    expect((await ch.connectCalendar(await signIn(b.userId, c.account))).ok).toBe(true);
    expect((await ch.processCalendarSync(NOW, [b.businessId])).ok).toBe(1);
    expect(await busyOf(c.id)).toHaveLength(1);
  });

  it("disconnecting removes the upcoming events; removing a member withdraws their access", async () => {
    const b = await business();
    const c = await connect(b.userId);
    await book(b, "10:00");
    own(c.account, "12:00", "13:00");
    await sync(c.id);
    expect(await ch.disconnectCalendar((await business()).businessId, c.id, NOW)).toBe(false);
    expect(await ch.disconnectCalendar(b.businessId, c.id, NOW)).toBe(true);
    expect(events(c.account).map((e) => e.title)).toEqual(["Dentist, private"]);
    expect(fake.state.revoked.has(`google:${c.account}`)).toBe(true);
    expect(await busyOf(c.id)).toHaveLength(0);

    const anna = await member(b.businessId, "Anna");
    const hers = await connect(anna);
    await team.removeMember(b.businessId, anna);
    expect(fake.state.revoked.has(`google:${hers.account}`)).toBe(true);
    expect(await connection(hers.id)).toBeUndefined();
  });
});
