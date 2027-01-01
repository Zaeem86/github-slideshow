import { fmtWeekday, money, msg, translateMsg, translator } from "@wakeelak/i18n";
/** الفواتير مع قاعدة البيانات (يحتاج TEST_DATABASE_URL). */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.APP_URL = "https://app.test";

function fakeSender() {
  const sent: { to: string; name: string; params: string[] }[] = [];
  return {
    sent,
    sender: {
      async sendText(): Promise<string> { throw new Error("no free text expected"); },
      async sendTemplate(_ch: unknown, to: string, name: string, _l: string, params: string[]) { sent.push({ to, name, params }); return `wamid.inv.${randomUUID()}`; },
    },
  };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("الفواتير", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let data: typeof import("@/lib/data/invoices");
  let A: string, B: string, cA: string, cA2: string, cB: string;
  const TZ = "Asia/Riyadh";
  let now: Date;
  const at = (d: string, t = "10:00") => agent.zonedTime(d, t, TZ);
  const rems = async (id: string) => (await dbm.db.select().from(dbm.reminders).where(orm.and(orm.eq(dbm.reminders.targetType, "invoice"), orm.eq(dbm.reminders.targetId, id))))
    .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime());

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    data = await import("@/lib/data/invoices");
    const accounts = await import("@/lib/data/accounts");
    now = at("2030-03-01", "08:00");
    const mk = async (n: string) => (await accounts.createBusinessWithOwner({ businessName: n, businessType: "ورشة", timezone: TZ, ownerName: "م", email: `${randomUUID()}@t.local`, password: "12345678", locale: "ar" })).businessId;
    A = await mk("ورشة الفواتير"); B = await mk("محل آخر");
    // الاختبارات تحاكي تواريخ في 2030: اشتراك فعّال حتى ذلك الحين حتى لا تُلغى التذكيرات بانتهاء التجربة
    for (const id of [A, B]) await agent.setSubscription(id, { plan: "growth", status: "active", currentPeriodEnd: new Date("2031-01-01T00:00:00Z") });
    const cust = async (b: string, phone: string | null, name: string) => (await dbm.db.insert(dbm.customers).values({ businessId: b, phone, name }).returning())[0].id;
    cA = await cust(A, "+966560000001", "خالد"); cA2 = await cust(A, "+966560000002", "منيرة"); cB = await cust(B, "+966560000003", "فيصل");
    await dbm.db.insert(dbm.channels).values({ businessId: A, kind: "whatsapp", externalId: `inv-${randomUUID()}`, tokenEncrypted: ch.encryptSecret("tok") });
  });

  it("ترقيم تلقائي، ونهاية يوم الاستحقاق، وجدول التذكيرات الخمسة", async () => {
    const inv = await agent.createInvoice({ businessId: A, customerId: cA, amountMinor: 85000, dueDate: "2030-03-20", now });
    expect(inv.number).toBe("1001");
    expect(agent.localDate(inv.dueDate, TZ)).toBe("2030-03-20");
    expect(agent.localTime(inv.dueDate, TZ)).toBe("23:59");
    const r = await rems(inv.id);
    expect(r.map((x) => [x.template, agent.localDate(x.sendAt, TZ), agent.localTime(x.sendAt, TZ)])).toEqual([
      ["invoice_before_7d", "2030-03-13", "10:00"], ["invoice_before_3d", "2030-03-17", "10:00"], ["invoice_due", "2030-03-20", "10:00"],
      ["invoice_overdue_3d", "2030-03-23", "10:00"], ["invoice_escalate", "2030-03-27", "10:00"],
    ]);
    const next = await agent.createInvoice({ businessId: A, customerId: cA2, amountMinor: 100, dueDate: "2030-03-02", now });
    expect(next.number).toBe("1002");
    // التذكيرات الفائتة لا تُجدول
    expect((await rems(next.id)).map((x) => x.template)).toEqual(["invoice_due", "invoice_overdue_3d", "invoice_escalate"]);
    await expect(agent.createInvoice({ businessId: A, customerId: cA, number: "1001", amountMinor: 1, dueDate: "2030-03-02", now })).rejects.toBeInstanceOf(agent.InvoiceNumberTakenError);
    // نفس الرقم في محل آخر مسموح
    expect((await agent.createInvoice({ businessId: B, customerId: cB, number: "1001", amountMinor: 1, dueDate: "2030-03-02", now })).number).toBe("1001");
  });

  it("ادعاء الدفع يوقف التذكيرات، والرفض يستأنف القادم منها، والتأكيد ينهيها", async () => {
    const inv = await agent.createInvoice({ businessId: A, customerId: cA, amountMinor: 5000, dueDate: "2030-03-20", now });
    await agent.claimInvoicePayment({ businessId: A, id: inv.id, note: "حوالة الراجحي", customerId: cA, now });
    expect((await rems(inv.id)).every((r) => r.status === "cancelled")).toBe(true);
    // عميل آخر أو محل آخر لا يستطيع
    await expect(agent.claimInvoicePayment({ businessId: A, id: inv.id, customerId: cA2 })).rejects.toBeInstanceOf(agent.InvoiceNotFoundError);
    await expect(agent.markInvoicePaid(B, inv.id)).rejects.toBeInstanceOf(agent.InvoiceNotFoundError);

    const later = at("2030-03-18", "12:00");
    await agent.rejectInvoiceClaim(A, inv.id, later);
    const resumed = (await rems(inv.id)).filter((r) => r.status === "pending").map((r) => r.template);
    expect(resumed).toEqual(["invoice_due", "invoice_overdue_3d", "invoice_escalate"]);

    const paid = await agent.markInvoicePaid(A, inv.id, later);
    expect(paid.status).toBe("paid");
    expect((await rems(inv.id)).some((r) => r.status === "pending")).toBe(false);
    await expect(agent.voidInvoice(A, inv.id)).rejects.toBeInstanceOf(agent.InvoiceNotFoundError);
  });

  it("الاستيراد: يتخطى الأرقام المكررة ويكمل البقية، وينشئ العملاء", async () => {
    const res = await agent.importInvoices(A, [
      { line: 2, number: "I-1", name: "شركة النور", phone: "+966570000001", amountMinor: 120000, dueDate: "2030-04-01", description: "عقد", payUrl: null },
      { line: 3, number: "1001", name: "مكرر", phone: null, amountMinor: 100, dueDate: "2030-04-01", description: null, payUrl: null },
      { line: 4, number: null, name: "شركة النور", phone: "+966570000001", amountMinor: 30000, dueDate: "2030-04-15", description: null, payUrl: "https://pay.test/1" },
    ], now);
    expect(res.imported.map((x) => x.line)).toEqual([2, 4]);
    expect(res.skipped).toEqual([{ line: 3, reason: msg("inv.numberTaken", { number: "1001" }) }]);
    expect(translateMsg(translator("ar"), res.skipped[0].reason)).toBe("رقم الفاتورة 1001 مستخدم من قبل.");
    const nour = await dbm.db.select().from(dbm.customers).where(orm.and(orm.eq(dbm.customers.businessId, A), orm.eq(dbm.customers.phone, "+966570000001")));
    expect(nour).toHaveLength(1);
  });

  it("الإجماليات وتقرير المتأخرات", async () => {
    const t = await data.invoiceTotals(A, TZ, at("2030-03-25"));
    expect(t.overdueCount).toBeGreaterThanOrEqual(2);
    const report = await data.overdueByCustomer(A, at("2030-03-25"));
    expect(report[0].total).toBeGreaterThan(0);
    expect(report.every((r) => r.oldest < at("2030-03-25"))).toBe(true);
    // المحل الآخر لا يرى فواتير A
    expect((await data.listInvoices(B, "all")).every((i) => i.customer === "فيصل")).toBe(true);
  });

  it("أدوات الوكيل: عرض الفواتير مع رابط الدفع، وتسجيل الدفع", async () => {
    const inv = await agent.createInvoice({ businessId: A, customerId: cA2, number: "M-77", amountMinor: 45000, dueDate: "2030-03-10", now });
    const ctx = { businessId: A, customerId: cA2, conversationId: null, now };
    const list = await agent.executeTool(ctx, "list_my_invoices", {});
    expect(list.content).toContain("M-77");
    expect(list.content).toContain("450 SAR");
    expect(list.content).toContain(`https://app.test/i/${inv.publicToken}`);
    // عميل آخر لا يرى فاتورة منيرة ولا يبلغ عن دفعها
    const other = { ...ctx, customerId: cA };
    expect((await agent.executeTool(other, "list_my_invoices", {})).content).not.toContain("M-77");
    expect((await agent.executeTool(other, "report_payment", { invoice_number: "M-77", note: "" })).isError).toBe(true);

    const r = await agent.executeTool(ctx, "report_payment", { invoice_number: "#M-77", note: "حولت أمس" });
    expect(r.content).toContain("Recorded that the customer paid");
    const [row] = await dbm.db.select().from(dbm.invoices).where(orm.eq(dbm.invoices.id, inv.id));
    expect(row).toMatchObject({ status: "payment_claimed", claimNote: "حولت أمس" });
    expect((await agent.executeTool(ctx, "report_payment", { invoice_number: "M-77", note: "" })).content).toContain("already recorded");
  });

  it("إرسال التذكيرات بالقالب، والتصعيد للمالك بعد 7 أيام دون رسالة للعميل", async () => {
    const inv = await agent.createInvoice({ businessId: A, customerId: cA, number: "R-1", amountMinor: 85000, dueDate: "2030-05-10", now });
    const f = fakeSender();
    await ch.processDueReminders(f.sender, at("2030-05-03", "10:05"));
    const mine = f.sent.filter((s) => s.params.includes("R-1"));
    expect(mine).toHaveLength(1);
    expect(mine[0].name).toBe("invoice_before_7d");
    expect(mine[0].params).toEqual(["خالد", "ورشة الفواتير", "R-1", money("ar", 85000, "SAR"), fmtWeekday("ar", "2030-05-10"), `https://app.test/i/${inv.publicToken}`]);

    const f2 = fakeSender();
    await ch.processDueReminders(f2.sender, at("2030-05-17", "10:05"));
    expect(f2.sent.filter((s) => s.params.includes("R-1")).map((s) => s.name)).toEqual(["invoice_before_3d", "invoice_due", "invoice_overdue_3d"]);
    const [row] = await dbm.db.select().from(dbm.invoices).where(orm.eq(dbm.invoices.id, inv.id));
    expect(row.escalatedAt).not.toBeNull();
    expect((await data.listInvoices(A, "escalated")).some((i) => i.number === "R-1")).toBe(true);
    const r = await rems(inv.id);
    expect(r.find((x) => x.template === "invoice_escalate")).toMatchObject({ status: "sent", note: msg("note.ownerAlerted") });
  });

  it("لا تذكير لفاتورة دُفعت أو لعميل أوقف التذكيرات", async () => {
    const paid = await agent.createInvoice({ businessId: A, customerId: cA, number: "P-1", amountMinor: 100, dueDate: "2030-06-10", now });
    await agent.markInvoicePaid(A, paid.id, now);
    await dbm.db.update(dbm.customers).set({ optOut: true }).where(orm.eq(dbm.customers.id, cA2));
    const opted = await agent.createInvoice({ businessId: A, customerId: cA2, number: "O-1", amountMinor: 100, dueDate: "2030-06-10", now });
    const f = fakeSender();
    await ch.processDueReminders(f.sender, at("2030-06-10", "10:05"));
    expect(f.sent.some((s) => s.params.includes("P-1") || s.params.includes("O-1"))).toBe(false);
    expect((await rems(opted.id)).filter((r) => r.status === "cancelled").length).toBeGreaterThan(0);
  });
});
