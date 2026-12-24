import { translateMsg, translator } from "@wakeelak/i18n";
/** حدود الباقات والاشتراكات مع قاعدة البيانات (يحتاج TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeClaude, text } from "./fake-claude";

process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!process.env.TEST_DATABASE_URL)("الباقات والاشتراك", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let widget: typeof import("@/lib/data/widget");
  let account: typeof import("@/lib/data/account");
  let mk: (n: string) => Promise<string>;

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    widget = await import("@/lib/data/widget");
    account = await import("@/lib/data/account");
    const accounts = await import("@/lib/data/accounts");
    mk = async (n) => (await accounts.createBusinessWithOwner({ businessName: n, businessType: "صالون", timezone: "Asia/Riyadh", ownerName: "م", email: `${randomUUID()}@t.local`, password: "12345678" })).businessId;
  });

  const handoffsOf = (conversationId: string) => dbm.db.select().from(dbm.handoffs).where(orm.eq(dbm.handoffs.conversationId, conversationId));

  it("محل جديد يبدأ بتجربة 14 يوماً", async () => {
    const id = await mk("تجربة");
    const [b] = await dbm.db.select().from(dbm.businesses).where(orm.eq(dbm.businesses.id, id));
    const e = agent.entitlements(b);
    expect(e.state).toBe("trialing");
    expect(e.trialDaysLeft).toBe(14);
  });

  it("بعد استنفاد محادثات الشهر: محادثة جديدة تذهب للفريق دون استدعاء النموذج، والقائمة تكمل", async () => {
    const A = await mk("حد المحادثات");
    await agent.setSubscription(A, { plan: "starter", status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const { client, requests } = fakeClaude(() => text("أهلاً"));
    const visitor = randomUUID();
    const old = await widget.addVisitorMessage(A, visitor, "مرحبا");
    await agent.processConversation(client, old.conversationId);
    expect(requests).toHaveLength(1);

    await dbm.db.update(dbm.usage).set({ conversations: 500 }).where(orm.eq(dbm.usage.businessId, A));
    const fresh = await widget.addVisitorMessage(A, randomUUID(), "كم السعر؟");
    const r = await agent.processConversation(client, fresh.conversationId);
    expect(r).toMatchObject({ status: "replied", handoff: true });
    expect(requests).toHaveLength(1); // لم يُستدعَ النموذج
    expect((await handoffsOf(fresh.conversationId))[0].reason).toBe("plan_limit");

    // المحادثة التي بدأت قبل الحد تكمل مع الوكيل
    expect((await widget.addVisitorMessage(A, visitor, "وسؤال ثاني")).conversationId).toBe(old.conversationId);
    expect(await agent.processConversation(client, old.conversationId)).toMatchObject({ status: "replied", handoff: false });
    expect(requests).toHaveLength(2);
  });

  it("انتهاء التجربة: لا رد للعميل، والمحادثة تنتظر الفريق", async () => {
    const A = await mk("تجربة منتهية");
    await dbm.db.update(dbm.businesses).set({ trialEndsAt: new Date(Date.now() - 1000) }).where(orm.eq(dbm.businesses.id, A));
    const { client, requests } = fakeClaude(() => text("لا يجب"));
    const s = await widget.addVisitorMessage(A, randomUUID(), "مرحبا");
    expect(await agent.processConversation(client, s.conversationId)).toMatchObject({ status: "skipped", reason: "plan" });
    expect(requests).toHaveLength(0);
    const [conv] = await dbm.db.select().from(dbm.conversations).where(orm.eq(dbm.conversations.id, s.conversationId));
    expect(conv.status).toBe("needs_human");
    expect(await dbm.db.select().from(dbm.messages).where(orm.and(orm.eq(dbm.messages.conversationId, s.conversationId), orm.eq(dbm.messages.role, "agent")))).toHaveLength(0);
  });

  it("باقة البداية: الوكيل لا يرى أدوات المواعيد والفواتير", async () => {
    const A = await mk("بداية");
    await agent.setSubscription(A, { plan: "starter", status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const { client, requests } = fakeClaude(() => text("سيرتب لك موظف الموعد"));
    const s = await widget.addVisitorMessage(A, randomUUID(), "أبي أحجز بكرة");
    await agent.processConversation(client, s.conversationId);
    expect(requests[0].tools!.map((t) => (t as { name: string }).name)).toEqual(["search_knowledge", "handoff_to_human"]);
    // ولو طلب النموذج أداة حجز تُرفض
    const out = await agent.executeTool({ businessId: A, customerId: null, conversationId: null, features: new Set() }, "check_availability", { service: "x", date: "2026-12-30" });
    expect(out.isError).toBe(true);
  });

  it("حد أعضاء الفريق", async () => {
    const A = await mk("فريق");
    await agent.setSubscription(A, { plan: "starter", status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const [b] = await dbm.db.select().from(dbm.businesses).where(orm.eq(dbm.businesses.id, A));
    await expect(agent.assertCanAddMember(b)).resolves.toBeUndefined(); // 1 من 2
    await dbm.db.insert(dbm.users).values({ businessId: A, name: "س", email: `${randomUUID()}@t.local`, passwordHash: "x", role: "staff" });
    await expect(agent.assertCanAddMember(b)).rejects.toBeInstanceOf(agent.PlanLimitError);
  });

  it("أحداث Stripe: الدفع يفعّل الباقة، فشل التجديد، ثم الإلغاء", async () => {
    process.env.STRIPE_PRICE_STARTER = "price_s"; process.env.STRIPE_PRICE_GROWTH = "price_g"; process.env.STRIPE_PRICE_BUSINESS = "price_b";
    const A = await mk("مشترك");
    const cus = `cus_${randomUUID().slice(0, 8)}`;
    const end = Math.floor(Date.now() / 1000) + 30 * 86400;
    const sub = (status: string) => ({ id: "sub_1", customer: cus, status, metadata: { business_id: A }, items: { data: [{ price: { id: "price_g" }, current_period_end: end }] } });
    const get = async () => (await dbm.db.select().from(dbm.businesses).where(orm.eq(dbm.businesses.id, A)))[0];

    expect(await ch.applyStripeEvent({ id: "e1", type: "checkout.session.completed", data: { object: { client_reference_id: A, customer: cus, subscription: "sub_1" } } })).toBe("linked");
    expect(await ch.applyStripeEvent({ id: "e2", type: "customer.subscription.created", data: { object: sub("active") } })).toBe("active");
    let b = await get();
    expect([b.plan, b.subscriptionStatus, b.stripeCustomerId]).toEqual(["growth", "active", cus]);
    expect(Math.round(b.currentPeriodEnd!.getTime() / 1000)).toBe(end);
    expect(agent.entitlements(b).state).toBe("active");

    // incomplete لا يغيّر شيئاً
    expect(await ch.applyStripeEvent({ id: "e3", type: "customer.subscription.updated", data: { object: sub("incomplete") } })).toBe("pending");
    await ch.applyStripeEvent({ id: "e4", type: "customer.subscription.updated", data: { object: sub("past_due") } });
    expect(agent.entitlements(await get()).state).toBe("past_due");
    await ch.applyStripeEvent({ id: "e5", type: "customer.subscription.deleted", data: { object: sub("canceled") } });
    b = await get();
    expect(b.subscriptionStatus).toBe("canceled");
    expect(agent.entitlements(b).state).toBe("active"); // حتى نهاية المدة

    // يُعرف المحل من العميل في Stripe إن غاب business_id
    expect(await ch.applyStripeEvent({ id: "e6", type: "customer.subscription.updated", data: { object: { ...sub("active"), metadata: {} } } })).toBe("active");
    expect(await ch.applyStripeEvent({ id: "e7", type: "customer.subscription.updated", data: { object: { ...sub("active"), metadata: {}, customer: "cus_unknown" } } })).toBe("unknown_business");
  });

  it("التذكيرات تُلغى إن لم تكن الميزة في الباقة", async () => {
    const A = await mk("تذكير بلا باقة");
    const [c] = await dbm.db.insert(dbm.customers).values({ businessId: A, name: "ن", phone: "+966500000001" }).returning();
    const inv = await agent.createInvoice({ businessId: A, customerId: c.id, amountMinor: 10000, dueDate: agent.localDate(new Date(Date.now() + 2 * 86_400_000), "Asia/Riyadh") });
    await agent.setSubscription(A, { plan: "starter", status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    await dbm.db.update(dbm.reminders).set({ sendAt: new Date(Date.now() - 1000) }).where(orm.and(orm.eq(dbm.reminders.targetId, inv.id), orm.eq(dbm.reminders.template, "invoice_due")));
    const sender = { async sendText(): Promise<string> { throw new Error("x"); }, async sendTemplate(): Promise<string> { throw new Error("must not send"); } };
    await ch.processDueReminders(sender);
    const [r] = await dbm.db.select().from(dbm.reminders).where(orm.and(orm.eq(dbm.reminders.targetId, inv.id), orm.eq(dbm.reminders.template, "invoice_due")));
    expect(r.status).toBe("cancelled");
    expect(r.note).toContain("plan.featureMissing");
    expect(translateMsg(translator("ar"), r.note!)).toContain("البداية");
  });

  it("تصدير البيانات بلا أسرار، والحذف يزيل كل شيء", async () => {
    const A = await mk("للحذف");
    const s = await widget.addVisitorMessage(A, randomUUID(), "رسالة");
    const data = await account.exportBusiness(A);
    expect(data.messages.map((m) => m.body)).toEqual(["رسالة"]);
    const raw = JSON.stringify(data);
    expect(raw).not.toContain("passwordHash");
    expect(raw).not.toContain("calendarToken");
    expect(raw).not.toContain("tokenEncrypted");
    await account.deleteBusiness(A);
    expect(await dbm.db.select().from(dbm.businesses).where(orm.eq(dbm.businesses.id, A))).toHaveLength(0);
    expect(await dbm.db.select().from(dbm.conversations).where(orm.eq(dbm.conversations.id, s.conversationId))).toHaveLength(0);
    expect(await dbm.db.select().from(dbm.users).where(orm.eq(dbm.users.businessId, A))).toHaveLength(0);
  });
});
