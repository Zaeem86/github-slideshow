import { fmtWeekday } from "@wakeelak/i18n";
/** الحجز وواتساب والتذكيرات مع قاعدة البيانات (يحتاج TEST_DATABASE_URL). */
import { beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";

process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

type Sent = { kind: "text" | "template"; to: string; body: string; params?: string[]; name?: string; token: string };
function fakeSender(opts: { fail?: boolean } = {}) {
  const sent: Sent[] = [];
  let n = 0;
  return {
    sent,
    sender: {
      async sendText(ch: { token: string }, to: string, body: string) {
        if (opts.fail) { const { WhatsAppError } = await import("@wakeelak/channels"); throw new WhatsAppError("rejected", 131026, 400); }
        sent.push({ kind: "text", to, body, token: ch.token }); return `wamid.text.${++n}.${randomUUID()}`;
      },
      async sendTemplate(ch: { token: string }, to: string, name: string, _lang: string, params: string[]) {
        sent.push({ kind: "template", to, body: name, name, params, token: ch.token }); return `wamid.tpl.${++n}.${randomUUID()}`;
      },
    },
  };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("الحجز وواتساب والتذكيرات", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let hours: typeof import("@/lib/data/hours");
  let A: string, B: string, svcA: string, svcB: string, custA: string, custA2: string, custB: string;
  const TZ = "Asia/Riyadh";
  const D = "2030-01-07"; // الاثنين
  let now: Date;
  const at = (t: string, d = D) => agent.zonedTime(d, t, TZ);

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    hours = await import("@/lib/data/hours");
    const accounts = await import("@/lib/data/accounts");
    const team = await import("@/lib/data/team");
    now = at("08:00", "2030-01-06");
    const mk = async (n: string) => (await accounts.createBusinessWithOwner({ businessName: n, businessType: "صالون", timezone: TZ, ownerName: "م", email: `${randomUUID()}@t.local`, password: "12345678", locale: "ar" })).businessId;
    A = await mk("محل الحجز أ"); B = await mk("محل الحجز ب");
    // الاختبارات تحاكي تواريخ في 2030: اشتراك فعّال حتى ذلك الحين حتى لا تُلغى التذكيرات بانتهاء التجربة
    for (const id of [A, B]) await agent.setSubscription(id, { plan: "growth", status: "active", currentPeriodEnd: new Date("2031-01-01T00:00:00Z") });
    const allWeek = Array.from({ length: 7 }, (_, d) => ({ weekday: d, opens: "09:00", closes: "21:00" }));
    await hours.setHours(A, null, allWeek);
    await hours.setHours(B, null, allWeek);
    // المحل ب فيه موظفتان تستقبلان مواعيد
    for (const name of ["سارة", "نورة"]) {
      await team.addMember(B, { name, email: `${randomUUID()}@t.local`, password: "12345678", role: "staff" });
    }
    const staffB = await dbm.db.select().from(dbm.users).where(orm.and(orm.eq(dbm.users.businessId, B), orm.eq(dbm.users.role, "staff")));
    for (const s of staffB) await hours.setHours(B, s.id, allWeek);
    const svc = async (b: string, name: string) => (await dbm.db.insert(dbm.services).values({ businessId: b, name, priceMinor: 6000, durationMin: 60 }).returning())[0].id;
    svcA = await svc(A, "قص شعر"); svcB = await svc(B, "صبغة");
    const cust = async (b: string, phone: string, name: string) => (await dbm.db.insert(dbm.customers).values({ businessId: b, phone, name }).returning())[0].id;
    custA = await cust(A, "+966500000001", "أحمد"); custA2 = await cust(A, "+966500000002", "خالد"); custB = await cust(B, "+966500000003", "ريم");
  });

  const book = (o: Partial<Parameters<typeof agent.bookAppointment>[0]> & { startsAt: Date }) =>
    agent.bookAppointment({ businessId: A, customerId: custA, serviceId: svcA, source: "agent", enforceHours: true, now, ...o });

  it("يحجز داخل ساعات العمل وينشئ تذكيرين", async () => {
    const appt = await book({ startsAt: at("10:00") });
    expect(appt.endsAt.toISOString()).toBe(at("11:00").toISOString());
    const rem = await dbm.db.select().from(dbm.reminders).where(orm.eq(dbm.reminders.targetId, appt.id));
    expect(rem.map((r) => [r.template, r.sendAt.toISOString()]).sort()).toEqual([
      ["appointment_24h", at("10:00", "2030-01-06").toISOString()],
      ["appointment_2h", at("08:00").toISOString()],
    ]);
  });

  it("يرفض نفس الوقت ويقترح أوقاتاً قريبة، ويرفض خارج ساعات العمل", async () => {
    const e = await book({ startsAt: at("10:30"), customerId: custA2 }).catch((x) => x);
    expect(e).toBeInstanceOf(agent.SlotUnavailableError);
    // يقترح أقرب الأوقات المتاحة للوقت المطلوب
    expect(e.alternatives.map((s: { start: Date }) => agent.localTime(s.start, TZ))).toEqual(["11:00", "11:15", "11:30", "11:45"]);
    await expect(book({ startsAt: at("22:00") })).rejects.toBeInstanceOf(agent.SlotUnavailableError);
    const slots = await agent.availableSlots(A, 60, D, now);
    const times = slots.map((s) => agent.localTime(s.start, TZ));
    expect(times).not.toContain("10:00");
    expect(times).not.toContain("09:15"); // 09:15–10:15 يتداخل مع 10:00
    expect(times).toContain("09:00");
    expect(times).toContain("11:00");
  });

  it("طلبان على نفس الوقت في نفس اللحظة: ينجح واحد فقط (قيد قاعدة البيانات)", async () => {
    const results = await Promise.allSettled([
      book({ startsAt: at("13:00") }),
      book({ startsAt: at("13:00"), customerId: custA2 }),
      book({ startsAt: at("13:30"), customerId: custA2 }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason instanceof agent.SlotUnavailableError)).toBe(true);
  });

  it("مع موظفتين: موعدان في نفس الوقت لموظفتين مختلفتين، والثالث يُرفض", async () => {
    const b1 = await agent.bookAppointment({ businessId: B, customerId: custB, serviceId: svcB, startsAt: at("15:00"), source: "agent", enforceHours: true, now });
    const b2 = await agent.bookAppointment({ businessId: B, customerId: custB, serviceId: svcB, startsAt: at("15:00"), source: "agent", enforceHours: true, now });
    expect(b1.staffId).not.toBe(b2.staffId);
    expect(b1.staffName).toBeTruthy();
    await expect(agent.bookAppointment({ businessId: B, customerId: custB, serviceId: svcB, startsAt: at("15:30"), source: "staff", enforceHours: false, now }))
      .rejects.toBeInstanceOf(agent.SlotUnavailableError);
  });

  it("النقل يعيد جدولة التذكيرات، والإلغاء يوقفها", async () => {
    const appt = await book({ startsAt: at("17:00"), customerId: custA2 });
    await agent.rescheduleAppointment({ businessId: A, id: appt.id, startsAt: at("18:00"), customerId: custA2, enforceHours: true, now });
    let rem = await dbm.db.select().from(dbm.reminders).where(orm.eq(dbm.reminders.targetId, appt.id));
    expect(rem.find((r) => r.template === "appointment_2h")!.sendAt.toISOString()).toBe(at("16:00").toISOString());
    // عميل آخر لا يستطيع إلغاء موعد غيره
    await expect(agent.cancelAppointment({ businessId: A, id: appt.id, customerId: custA })).rejects.toBeInstanceOf(agent.BookingNotFoundError);
    // محل آخر لا يستطيع
    await expect(agent.cancelAppointment({ businessId: B, id: appt.id })).rejects.toBeInstanceOf(agent.BookingNotFoundError);
    await agent.cancelAppointment({ businessId: A, id: appt.id, customerId: custA2 });
    rem = await dbm.db.select().from(dbm.reminders).where(orm.eq(dbm.reminders.targetId, appt.id));
    expect(rem.every((r) => r.status === "cancelled")).toBe(true);
    expect(agent.localTime((await agent.availableSlots(A, 60, D, now)).find((s) => agent.localTime(s.start, TZ) === "18:00")!.start, TZ)).toBe("18:00");
  });

  it("أدوات الوكيل: البحث عن أوقات، الحجز، عرض المواعيد، والإلغاء", async () => {
    const ctx = { businessId: A, customerId: custA2, conversationId: null, now };
    const avail = await agent.executeTool(ctx, "check_availability", { service: "قص الشعر", date: "2030-01-08" });
    expect(avail.content).toContain("09:00");
    const wrong = await agent.executeTool(ctx, "check_availability", { service: "مساج", date: "2030-01-08" });
    expect(wrong).toMatchObject({ isError: true });
    expect(wrong.content).toContain("قص شعر");
    const past = await agent.executeTool(ctx, "check_availability", { service: "قص شعر", date: "2029-12-01" });
    expect(past.isError).toBe(true);

    const booked = await agent.executeTool(ctx, "book_appointment", { service: "قص شعر", date: "2030-01-08", time: "11:00", customer_name: "خالد" });
    expect(booked.content).toContain("Booked.");
    const id = booked.content.match(/Booking id: ([0-9a-f-]{36})/)![1];

    const list = await agent.executeTool(ctx, "list_my_appointments", {});
    expect(list.content).toContain(id);
    expect(list.content).toContain("11:00");
    // عميل آخر لا يرى موعد خالد ولا يلغيه
    const other = { ...ctx, customerId: custA };
    expect((await agent.executeTool(other, "list_my_appointments", {})).content).not.toContain(id);
    expect((await agent.executeTool(other, "cancel_appointment", { appointment_id: id })).isError).toBe(true);

    const moved = await agent.executeTool(ctx, "reschedule_appointment", { appointment_id: id, date: "2030-01-08", time: "12:00" });
    expect(moved.content).toContain("was moved to");
    expect((await agent.executeTool(ctx, "cancel_appointment", { appointment_id: id })).content).toContain("was cancelled");

    // صندوق التجربة لا يكتب شيئاً
    const dry = await agent.executeTool({ businessId: A, customerId: null, conversationId: null, now, dryRun: true }, "book_appointment", { service: "قص شعر", date: "2030-01-08", time: "14:00", customer_name: "" });
    expect(dry.content).toContain("Try-it mode");
  });

  describe("واتساب", () => {
    const PHONE_ID = String(Date.now()).slice(-12);
    const RUN = randomUUID();
    const payload = (wamid: string, text: string, from = "966511111111") => ({
      object: "whatsapp_business_account",
      entry: [{ id: "x", changes: [{ field: "messages", value: {
        messaging_product: "whatsapp", metadata: { display_phone_number: "966500000000", phone_number_id: PHONE_ID },
        contacts: [{ profile: { name: "فهد" }, wa_id: from }],
        messages: [{ from, id: wamid, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
      } }] }],
    });

    beforeAll(async () => {
      await dbm.db.insert(dbm.channels).values({ businessId: A, kind: "whatsapp", externalId: PHONE_ID, tokenEncrypted: ch.encryptSecret("secret-token-A"), displayName: "+966 50 000 0000" });
    });

    it("التوقيع والتشفير", () => {
      const raw = JSON.stringify({ a: 1 });
      const sig = `sha256=${createHmac("sha256", "app-secret").update(raw).digest("hex")}`;
      expect(ch.verifySignature(raw, sig, "app-secret")).toBe(true);
      expect(ch.verifySignature(raw + " ", sig, "app-secret")).toBe(false);
      expect(ch.verifySignature(raw, null, "app-secret")).toBe(false);
      const enc = ch.encryptSecret("abc");
      expect(enc).not.toContain("abc");
      expect(ch.decryptSecret(enc)).toBe("abc");
    });

    it("يحفظ الرسالة الواردة مرة واحدة حتى لو أعادت Meta إرسالها", async () => {
      const { messages } = ch.parseWebhook(payload(`wamid.IN1.${RUN}`, "مرحبا"));
      expect(messages[0]).toMatchObject({ from: "966511111111", name: "فهد", text: "مرحبا" });
      const first = await ch.saveWhatsAppInbound(messages[0]);
      const again = await ch.saveWhatsAppInbound(messages[0]);
      expect(first).toMatchObject({ duplicate: false, status: "bot" });
      expect(again).toMatchObject({ duplicate: true, conversationId: first!.conversationId });
      const [c] = await dbm.db.select().from(dbm.customers).where(orm.and(orm.eq(dbm.customers.businessId, A), orm.eq(dbm.customers.phone, "+966511111111")));
      expect(c.name).toBe("فهد");
      // رقم غير مربوط
      expect(await ch.saveWhatsAppInbound({ ...messages[0], phoneNumberId: "999", wamid: `wamid.X.${RUN}` })).toBeNull();
    });

    it("يرسل رد الوكيل إلى واتساب، ويرفض خارج نافذة 24 ساعة", async () => {
      const saved = (await ch.saveWhatsAppInbound(ch.parseWebhook(payload(`wamid.IN2.${RUN}`, "كم السعر؟"))[ "messages"][0]))!;
      const [m] = await dbm.db.insert(dbm.messages).values({ businessId: A, conversationId: saved.conversationId, role: "agent", body: "60 ريال" }).returning();
      const f = fakeSender();
      expect(await ch.deliverMessage(m.id, f.sender)).toBe("sent");
      expect(f.sent[0]).toMatchObject({ kind: "text", to: "+966511111111", body: "60 ريال", token: "secret-token-A" });
      expect(await ch.deliverMessage(m.id, f.sender)).toBe("already");

      await ch.applyStatus({ wamid: (await dbm.db.select().from(dbm.messages).where(orm.eq(dbm.messages.id, m.id)))[0].externalId!, status: "read", error: null });
      const [m2] = await dbm.db.insert(dbm.messages).values({ businessId: A, conversationId: saved.conversationId, role: "staff", body: "متأخر" }).returning();
      expect(await ch.deliverMessage(m2.id, f.sender, new Date(Date.now() + 25 * 3600_000))).toBe("failed");
      const rows = await dbm.db.select().from(dbm.messages).where(orm.inArray(dbm.messages.id, [m.id, m2.id]));
      expect(rows.find((r) => r.id === m.id)!.deliveryStatus).toBe("read");
      expect(rows.find((r) => r.id === m2.id)!.deliveryError).toContain("24");
    });

    it("التذكيرات: تُرسل بالقالب وتُحفظ في المحادثة، ولا تُرسل لمن أوقفها أو لموعد ملغي", async () => {
      const [c1] = await dbm.db.insert(dbm.customers).values({ businessId: A, phone: "+966522222222", name: "سلمان" }).returning();
      const [c2] = await dbm.db.insert(dbm.customers).values({ businessId: A, phone: "+966533333333", name: "مها", optOut: true }).returning();
      const a1 = await book({ startsAt: at("19:00", "2030-01-09"), customerId: c1.id });
      await book({ startsAt: at("20:00", "2030-01-09"), customerId: c2.id });
      const a3 = await book({ startsAt: at("09:00", "2030-01-09"), customerId: c1.id });
      await agent.cancelAppointment({ businessId: A, id: a3.id });

      const f = fakeSender();
      // بعد حلول تذكير «قبل يوم» للموعدين (19:00 و20:00 من اليوم السابق)
      const run = await ch.processDueReminders(f.sender, at("20:30", "2030-01-08"));
      const mine = f.sent.filter((s) => s.to === "+966522222222");
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ kind: "template", name: "appointment_24h" });
      // Arabic business: Arabic template, variables in the Arabic text's order
      expect(mine[0].params).toEqual(["سلمان", "قص شعر", "محل الحجز أ", fmtWeekday("ar", "2030-01-09"), "19:00"]);
      expect(fmtWeekday("ar", "2030-01-09")).toContain("الأربعاء");
      expect(f.sent.some((s) => s.to === "+966533333333")).toBe(false);
      expect(run.sent).toBeGreaterThanOrEqual(1);

      const rem = await dbm.db.select().from(dbm.reminders).where(orm.inArray(dbm.reminders.targetId, [a1.id]));
      expect(rem.find((r) => r.template === "appointment_24h")!.status).toBe("sent");
      expect(rem.find((r) => r.template === "appointment_2h")!.status).toBe("pending");
      const convMsgs = await dbm.db.select().from(dbm.messages).innerJoin(dbm.conversations, orm.eq(dbm.conversations.id, dbm.messages.conversationId))
        .where(orm.eq(dbm.conversations.customerId, c1.id));
      expect(convMsgs[0].messages.body).toContain("تذكير بموعدك لـقص شعر");

      // تشغيل ثانٍ في نفس الوقت لا يكرر الإرسال
      const f2 = fakeSender();
      await ch.processDueReminders(f2.sender, at("20:30", "2030-01-08"));
      expect(f2.sent.filter((s) => s.to === "+966522222222")).toHaveLength(0);
    });

    it("كلمة «إيقاف» توقف التذكيرات دون استدعاء النموذج", async () => {
      const saved = (await ch.saveWhatsAppInbound(ch.parseWebhook(payload(`wamid.STOP.${RUN}`, "إيقاف", "966544444444")).messages[0]))!;
      const neverCalled = { beta: { messages: { create: async () => { throw new Error("should not call Claude"); } } } } as never;
      const r = await agent.processConversation(neverCalled, saved.conversationId);
      expect(r.status).toBe("replied");
      const [c] = await dbm.db.select().from(dbm.customers).where(orm.and(orm.eq(dbm.customers.businessId, A), orm.eq(dbm.customers.phone, "+966544444444")));
      expect(c.optOut).toBe(true);
      expect(agent.optKeyword("ايقاف التذكيرات")).toBe("out");
      expect(agent.optKeyword("أبي ألغي موعدي")).toBeNull();
    });
  });
});
