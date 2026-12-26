/** Morning summary and review requests, against the database (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Mail } from "@wakeelak/channels";
import { reviewSettingsSchema } from "@/lib/validation";

process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

describe("review link", () => {
  const ok = (v: string) => reviewSettingsSchema.safeParse({ reviewUrl: v }).success;
  it("accepts only full https links", () => {
    expect(ok("https://g.page/r/abc/review")).toBe(true);
    expect(ok("")).toBe(true);
    for (const bad of ["g.page/r/abc", "http://example.com", "javascript:alert(1)", "https://a.fi/x y"]) expect(ok(bad), bad).toBe(false);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("morning summary and review requests", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let data: typeof import("@/lib/data/business");
  let accounts: typeof import("@/lib/data/accounts");
  const TZ = "Europe/Helsinki";
  const D = "2030-03-12"; // a Tuesday
  const at = (time: string, d = D) => agent.zonedTime(d, time, TZ);
  const REVIEW = "https://g.page/r/abc/review";

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    data = await import("@/lib/data/business");
    accounts = await import("@/lib/data/accounts");
  });

  async function business(opts: { whatsapp?: boolean; reviews?: boolean } = {}) {
    const email = `${randomUUID()}@t.local`;
    const { businessId } = await accounts.createBusinessWithOwner({ businessName: "Salon <Aurora>", businessType: "Kampaamo", timezone: TZ, ownerName: "Liisa", email, password: "12345678", locale: "en" });
    await agent.setSubscription(businessId, { plan: "growth", status: "active", currentPeriodEnd: new Date("2031-01-01T00:00:00Z") });
    if (opts.whatsapp !== false) await dbm.db.insert(dbm.channels).values({ businessId, kind: "whatsapp", externalId: randomUUID(), tokenEncrypted: ch.encryptSecret("tok") });
    if (opts.reviews !== false) await data.setReviewSettings(businessId, { reviewRequestsEnabled: true, reviewUrl: REVIEW });
    return { businessId, email };
  }
  async function customer(businessId: string, name = "Matti") {
    const [c] = await dbm.db.insert(dbm.customers).values({ businessId, name, phone: `3584${Math.floor(Math.random() * 1e8)}` }).returning();
    return c;
  }
  async function appointment(businessId: string, customerId: string, start: Date) {
    const [a] = await dbm.db.insert(dbm.appointments).values({ businessId, customerId, startsAt: start, endsAt: new Date(start.getTime() + 3_600_000) }).returning();
    return a;
  }
  const requests = (businessId: string) => dbm.db.select().from(dbm.reminders)
    .where(orm.and(orm.eq(dbm.reminders.businessId, businessId), orm.eq(dbm.reminders.template, "review_request"))).orderBy(dbm.reminders.createdAt);
  const sender = () => {
    const sent: { to: string; name: string; params: string[] }[] = [];
    return {
      sent,
      sender: {
        async sendText(): Promise<string> { return `wamid.${randomUUID()}`; },
        async sendTemplate(_c: unknown, to: string, name: string, _l: string, params: string[]) { sent.push({ to, name, params }); return `wamid.${randomUUID()}`; },
      },
    };
  };

  it("asks two hours after the visit, moved into the daytime", () => {
    const send = (end: string, now = end) => agent.reviewSendAt(at(end), at(now), TZ);
    expect(send("12:00")).toEqual(at("14:00"));
    expect(send("18:30")).toEqual(at("10:00", "2030-03-13")); // 20:30 is too late
    expect(send("12:00", "23:30")).toEqual(at("10:00", "2030-03-13")); // marked done at night
    expect(agent.reviewSendAt(at("05:00"), at("05:00"), TZ)).toEqual(at("10:00"));
  });

  it("marking done schedules one request, which is sent with the business's link", async () => {
    const { businessId } = await business();
    const c = await customer(businessId);
    const a = await appointment(businessId, c.id, at("11:00"));
    await agent.setAppointmentStatus(businessId, a.id, "completed", at("12:00"));
    await agent.setAppointmentStatus(businessId, a.id, "completed", at("12:01"));
    let rows = await requests(businessId);
    expect(rows.map((r) => [r.status, r.sendAt])).toEqual([["pending", at("14:01")]]);
    const s = sender();
    await ch.processDueReminders(s.sender, at("14:05"));
    expect(s.sent.filter((m) => m.to === c.phone)).toEqual([{ to: c.phone, name: "review_request", params: ["Matti", "Salon <Aurora>", REVIEW] }]);
    rows = await requests(businessId);
    expect(rows[0].status).toBe("sent");
    const [m] = await dbm.db.select().from(dbm.messages).where(orm.eq(dbm.messages.businessId, businessId));
    expect(m.body).toContain(REVIEW);
    // marking done again never sends a second one
    await agent.setAppointmentStatus(businessId, a.id, "completed", at("15:00"));
    expect((await requests(businessId))[0].status).toBe("sent");

    // the same customer is not asked again a week later
    const b = await appointment(businessId, c.id, at("11:00", "2030-03-19"));
    await agent.setAppointmentStatus(businessId, b.id, "completed", at("12:00", "2030-03-19"));
    const s2 = sender();
    await ch.processDueReminders(s2.sender, at("15:00", "2030-03-19"));
    expect(s2.sent.filter((x) => x.to === c.phone)).toEqual([]);
    expect((await requests(businessId))[1].status).toBe("cancelled");
  });

  it("no-show, opt-out, turning it off, or an old appointment send nothing", async () => {
    const { businessId } = await business();
    const done = async (opts: { day?: string; markedAt?: Date } = {}) => {
      const c = await customer(businessId);
      const a = await appointment(businessId, c.id, at("11:00", opts.day ?? D));
      await agent.setAppointmentStatus(businessId, a.id, "completed", opts.markedAt ?? at("12:00", opts.day ?? D));
      return { c, a };
    };
    const noShow = await done();
    await agent.setAppointmentStatus(businessId, noShow.a.id, "no_show", at("12:10"));
    const optedOut = await done();
    await dbm.db.update(dbm.customers).set({ optOut: true }).where(orm.eq(dbm.customers.id, optedOut.c.id));
    await done({ day: "2030-03-01", markedAt: at("12:00") }); // tidying up old appointments
    let s = sender();
    await ch.processDueReminders(s.sender, at("18:00"));
    expect(s.sent.filter((x) => [noShow.c.phone, optedOut.c.phone].includes(x.to))).toEqual([]);
    expect((await requests(businessId)).map((r) => r.status)).toEqual(["cancelled", "cancelled"]);

    await done();
    await data.setReviewSettings(businessId, { reviewRequestsEnabled: false, reviewUrl: REVIEW });
    await done();
    s = sender();
    await ch.processDueReminders(s.sender, at("19:00"));
    expect((await requests(businessId)).map((r) => r.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
  });

  it("the summary lists today, what is overdue and what is waiting, once a day", async () => {
    const { businessId, email } = await business({ reviews: false });
    const c = await customer(businessId, "Anna <b>");
    await appointment(businessId, c.id, at("13:30"));
    await appointment(businessId, c.id, at("09:00", "2030-03-11")); // yesterday, never marked
    const inv = { businessId, customerId: c.id, status: "open" as const };
    await dbm.db.insert(dbm.invoices).values([
      { ...inv, number: "1001", amountMinor: 5000, dueDate: at("12:00", "2030-03-01") },
      { ...inv, number: "1002", amountMinor: 2500, dueDate: at("12:00") },
      { ...inv, number: "1003", amountMinor: 9900, dueDate: at("12:00", "2030-04-01") },
      { ...inv, number: "1004", amountMinor: 100, dueDate: at("12:00", "2030-03-01"), status: "paid" as const },
    ]);
    const mails: Mail[] = [];
    const run = (time: string, d = D) => ch.processDailyBriefs(at(time, d), async (m) => { mails.push(m); }, [businessId]);
    expect((await run("06:59")).sent).toBe(0); // before the chosen hour
    expect((await run("07:00")).sent).toBe(1);
    expect((await run("07:01")).sent).toBe(0);
    const [mail] = mails;
    expect(mail.to).toBe(email);
    expect(mail.subject).toContain("Salon <Aurora>");
    expect(mail.text).toContain("13:30 · Anna <b>");
    expect(mail.text).toContain("Overdue invoices: 1 (€50)");
    expect(mail.text).toContain("Invoices due today: 1 (€25)");
    expect(mail.text).not.toContain("#1003");
    expect(mail.text).toContain("1 past appointment is not marked");
    expect(mail.html).toContain("Anna &lt;b&gt;");
    expect(mail.html).not.toContain("Anna <b>");
    expect((await run("15:00", "2030-03-13")).sent).toBe(0); // too late for a morning summary
  });

  it("a failed send is retried later; off, or nothing to report, sends nothing", async () => {
    const { businessId } = await business();
    const c = await customer(businessId);
    await appointment(businessId, c.id, at("13:00"));
    const fail = await ch.processDailyBriefs(at("07:00"), async () => { throw new Error("smtp down"); }, [businessId]);
    expect(fail.failed).toBe(1);
    const mails: Mail[] = [];
    const run = (when: Date) => ch.processDailyBriefs(when, async (m) => { mails.push(m); }, [businessId]);
    expect((await run(at("07:05"))).sent).toBe(0); // waits before retrying
    expect((await run(at("07:20"))).sent).toBe(1);

    await data.setBriefSettings(businessId, { dailyBriefEnabled: false, dailyBriefHour: 7 });
    await appointment(businessId, c.id, at("13:00", "2030-03-13"));
    expect((await run(at("07:00", "2030-03-13"))).sent).toBe(0);

    const empty = await business();
    expect(await ch.processDailyBriefs(at("07:00"), async (m) => { mails.push(m); }, [empty.businessId])).toEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(mails).toHaveLength(1);
  });
});
