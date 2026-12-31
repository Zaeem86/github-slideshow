/** Support tools: read-only access, diagnosis, messages and replies (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import { can } from "@/lib/permissions";
import { supportContact } from "@/lib/support-contact";

describe("support access is read-only", () => {
  const status = (method: string, cookie?: string) =>
    proxy(new NextRequest("http://app.test/dashboard/settings", { method, headers: cookie ? { cookie } : {} })).status;

  it("refuses every change while the visit's cookie is there, and nothing otherwise", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(status(m, "wk_session=a; wk_support=b")).toBe(403);
    expect(status("GET", "wk_support=b")).toBe(200);
    expect(status("POST", "wk_session=a")).toBe(200);
  });

  it("only the owner can allow it", () => {
    expect(can("owner", "support:grant")).toBe(true);
    expect(can("admin", "support:grant")).toBe(false);
    expect(can("staff", "support:grant")).toBe(false);
  });

  it("shows the contact details that are set, and only valid ones", () => {
    expect(supportContact({})).toEqual({ email: null, whatsapp: null });
    expect(supportContact({ SUPPORT_EMAIL: "help@wakeelak.fi", SUPPORT_WHATSAPP: "+358 40 123 4567" }))
      .toEqual({ email: "help@wakeelak.fi", whatsapp: { label: "+358 40 123 4567", url: "https://wa.me/358401234567" } });
    expect(supportContact({ SUPPORT_EMAIL: "nonsense", SUPPORT_WHATSAPP: "12" })).toEqual({ email: null, whatsapp: null });
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("support tools", () => {
  let agent: typeof import("@wakeelak/agent");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let i18n: typeof import("@wakeelak/i18n");
  let accounts: typeof import("@/lib/data/accounts");
  let support: typeof import("@/lib/data/support");
  let feedback: typeof import("@/lib/data/feedback");
  let diagnosis: typeof import("@/lib/data/diagnosis");

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    i18n = await import("@wakeelak/i18n");
    accounts = await import("@/lib/data/accounts");
    support = await import("@/lib/data/support");
    feedback = await import("@/lib/data/feedback");
    diagnosis = await import("@/lib/data/diagnosis");
  });

  async function business() {
    const email = `${randomUUID()}@t.local`;
    const { businessId, userId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email, password: "12345678", locale: "fi" });
    return { businessId, userId, email };
  }

  it("a visit needs a grant, belongs to one admin, and ends with the grant", async () => {
    const { businessId, userId } = await business();
    const other = await business();
    expect(await support.startVisit(businessId, "boss@wakeelak.fi")).toBeNull();

    await support.grantSupport(businessId, userId, 24);
    const visit = (await support.startVisit(businessId, "Boss@wakeelak.fi"))!;
    expect((await support.visitedBusiness(visit.token, "boss@wakeelak.fi"))?.businessId).toBe(businessId);
    expect(await support.visitedBusiness(visit.token, "someone@wakeelak.fi")).toBeNull();
    expect(await support.visitedBusiness("made-up", "boss@wakeelak.fi")).toBeNull();
    // the grant of one business opens nothing else
    expect(await support.startVisit(other.businessId, "boss@wakeelak.fi")).toBeNull();
    // it runs out
    expect(await support.visitedBusiness(visit.token, "boss@wakeelak.fi", new Date(Date.now() + 25 * 3_600_000))).toBeNull();

    await support.revokeSupport(businessId);
    expect(await support.visitedBusiness(visit.token, "boss@wakeelak.fi")).toBeNull();
    expect((await support.supportVisitLog(businessId)).map((v) => v.adminEmail)).toEqual(["boss@wakeelak.fi"]);

    // a new grant doesn't revive an old visit; leaving ends a visit
    await support.grantSupport(businessId, userId, 999);
    const g = (await support.activeGrant(businessId))!;
    expect(g.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);
    expect(await support.visitedBusiness(visit.token, "boss@wakeelak.fi")).toBeNull();
    const second = (await support.startVisit(businessId, "boss@wakeelak.fi"))!;
    await support.endVisit(second.token);
    expect(await support.visitedBusiness(second.token, "boss@wakeelak.fi")).toBeNull();
  });

  it("diagnosis names what stops the assistant, without any customer's words", async () => {
    const { businessId } = await business();
    const texts = async () => {
      const r = (await diagnosis.diagnose(businessId))!;
      return Object.fromEntries(r.checks.map((c) => [c.id, { level: c.level, text: i18n.translateMsg(i18n.translator("en"), c.text) }]));
    };
    let c = await texts();
    expect(c.subscription.level).toBe("ok");
    expect(c.services.level).toBe("bad");
    expect(c.hours.level).toBe("warn");
    expect(c.knowledge.level).toBe("warn");
    expect(c.waiting.level).toBe("ok");

    const [customer] = await dbm.db.insert(dbm.customers).values({ businessId, name: "Matti" }).returning();
    const [conv] = await dbm.db.insert(dbm.conversations).values({ businessId, customerId: customer.id }).returning();
    await dbm.db.insert(dbm.messages).values({ businessId, conversationId: conv.id, role: "customer", body: "salainen kysymys", createdAt: new Date(Date.now() - 20 * 60_000) });
    await agent.setSubscription(businessId, { status: "trialing", trialEndsAt: new Date(Date.now() - 1000) });
    c = await texts();
    expect(c.subscription.level).toBe("bad");
    expect(c.waiting).toEqual({ level: "bad", text: "1 customer has waited more than 5 minutes for the assistant." });
    expect(JSON.stringify(await diagnosis.diagnose(businessId))).not.toContain("salainen");

    // once a member takes over it is no longer "waiting for the assistant"
    await dbm.db.update(dbm.conversations).set({ status: "human" }).where(orm.eq(dbm.conversations.id, conv.id));
    c = await texts();
    expect(c.waiting.level).toBe("ok");
    expect(c.handoffs.level).toBe("info");
  });

  it("a reply is saved, closes the message and is emailed to its author", async () => {
    const { businessId, userId, email } = await business();
    const [f] = await dbm.db.insert(dbm.platformFeedback).values({ businessId, userId, kind: "bug", body: "Ei toimi {reply}" }).returning();
    const sent: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((s: string) => void sent.push(s));
    process.env.SMTP_URL = "log";
    // whoever signed up first runs the platform: make it a known account for this test
    const boss = await business();
    await dbm.db.delete(dbm.platformStaff);
    await dbm.db.insert(dbm.platformStaff).values({ userId: boss.userId, owner: true });
    try {
      await feedback.notifyAdmins(f.id, "http://app.test");
      expect(sent[0]).toContain(`to=${boss.email}`);
      expect(sent[0]).toContain(email);
      expect(sent[0]).toContain("Ei toimi {reply}");
      expect(await feedback.replyToFeedback(f.id, "Korjattu!", "http://app.test")).toBe("sent");
      expect(sent[1]).toContain(`to=${email}`);
      expect(sent[1]).toContain("Korjattu!");
      expect(sent[1]).toContain("http://app.test/dashboard/support");
    } finally {
      delete process.env.SMTP_URL;
      log.mockRestore();
    }
    const [saved] = await feedback.messagesFor(businessId, userId, false);
    expect([saved.f.reply, !!saved.f.repliedAt, !!saved.f.resolvedAt]).toEqual(["Korjattu!", true, true]);
    // without email it is kept for their Support page
    expect(await feedback.replyToFeedback(f.id, "Toinen", "http://app.test")).toBe("saved");
    // someone else in another business never sees it
    const other = await business();
    expect(await feedback.messagesFor(other.businessId, other.userId, true)).toEqual([]);
  });
});
