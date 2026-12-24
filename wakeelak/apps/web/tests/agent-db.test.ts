/** تكامل الوكيل مع قاعدة البيانات (يحتاج TEST_DATABASE_URL). */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { fakeClaude, text, tool } from "./fake-claude";

describe.skipIf(!process.env.TEST_DATABASE_URL)("الوكيل مع قاعدة البيانات", () => {
  let agent: typeof import("@wakeelak/agent");
  let widget: typeof import("@/lib/data/widget");
  let inbox: typeof import("@/lib/data/inbox");
  let dbm: typeof import("@wakeelak/db");
  let A: string, B: string;

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    widget = await import("@/lib/data/widget");
    inbox = await import("@/lib/data/inbox");
    const accounts = await import("@/lib/data/accounts");
    const mk = async (n: string) => (await accounts.createBusinessWithOwner({ businessName: n, businessType: "صالون", timezone: "Asia/Riyadh", ownerName: "م", email: `${randomUUID()}@t.local`, password: "12345678" })).businessId;
    A = await mk("محل أ"); B = await mk("محل ب");
    await agent.addKnowledge(A, [
      { title: "وين موقعكم؟", text: "نحن في حي النرجس، شارع الأمير سعود، بجانب صيدلية النهدي." },
      { title: "طرق الدفع", text: "نقبل الدفع نقداً وبالبطاقة ومدى وApple Pay." },
      { title: "سياسة الإلغاء", text: "يمكن إلغاء الموعد مجاناً قبل 6 ساعات." },
    ]);
    await agent.addKnowledge(B, [{ title: "موقعنا", text: "محل ب في جدة" }]);
  });

  it("البحث يجد الفقرة الصحيحة رغم اختلاف الكتابة", async () => {
    const hits = await agent.searchKnowledge(A, "وين الموقع حقكم");
    expect(hits[0]?.title).toBe("وين موقعكم؟");
    const pay = await agent.searchKnowledge(A, "تقبلون بطاقه مدى؟");
    expect(pay[0]?.title).toBe("طرق الدفع");
    expect(await agent.searchKnowledge(A, "هل عندكم مسبح")).toHaveLength(0);
  });

  it("البحث لا يعيد معرفة محل آخر", async () => {
    const hits = await agent.searchKnowledge(B, "الموقع");
    expect(hits.map((h) => h.text)).toEqual(["محل ب في جدة"]);
  });

  it("رسالة زائر ← رد الوكيل يُحفظ مع سجل الأدوات ويظهر للزائر", async () => {
    const v = randomUUID();
    const saved = await widget.addVisitorMessage(A, v, "وين موقعكم؟");
    const { client } = fakeClaude((req, n) => n === 0
      ? tool("search_knowledge", { query: "موقع المحل" })
      : text(`نحن في ${JSON.stringify(req.messages.at(-1)).includes("النرجس") ? "حي النرجس" : "؟"}`));
    const r = await agent.processConversation(client, saved.conversationId);
    expect(r).toMatchObject({ status: "replied", handoff: false });
    const seen = await widget.visitorMessages(A, v);
    expect(seen.messages.map((m) => [m.role, m.body])).toEqual([["customer", "وين موقعكم؟"], ["agent", "نحن في حي النرجس"]]);
    expect(JSON.stringify(seen)).not.toContain("search_knowledge"); // الزائر لا يرى الأدوات
    const c = await inbox.getConversation(A, saved.conversationId);
    expect((c!.messages[1].toolCalls as unknown[]).length).toBe(1);
    // لا يرد مرتين على نفس الرسالة
    expect(await agent.processConversation(client, saved.conversationId)).toMatchObject({ status: "skipped", reason: "already_answered" });
  });

  it("التحويل لموظف يغيّر الحالة وينشئ تنبيهاً، والوكيل يتوقف حتى يُعاد له", async () => {
    const v = randomUUID();
    const saved = await widget.addVisitorMessage(A, v, "أبي أسترجع فلوسي");
    const { client } = fakeClaude([tool("handoff_to_human", { reason: "refund", summary: "يطلب استرداد مبلغ" }), text("سيتواصل معك موظف قريباً.")]);
    await agent.processConversation(client, saved.conversationId);
    let c = await inbox.getConversation(A, saved.conversationId);
    expect(c!.status).toBe("needs_human");
    expect(c!.openHandoffs[0]).toMatchObject({ reason: "refund" });

    await widget.addVisitorMessage(A, v, "متى؟");
    expect(await agent.processConversation(client, saved.conversationId)).toMatchObject({ status: "skipped", reason: "not_bot" });

    const owner = (await dbm.db.select().from(dbm.users).where((await import("drizzle-orm")).eq(dbm.users.businessId, A)))[0];
    expect(await inbox.staffReply(A, saved.conversationId, owner.id, "تم تحويل المبلغ")).toBeTruthy();
    c = await inbox.getConversation(A, saved.conversationId);
    expect(c!.status).toBe("human");
    expect(c!.openHandoffs).toHaveLength(0);
    expect((await widget.visitorMessages(A, v)).messages.at(-1)).toMatchObject({ role: "staff", body: "تم تحويل المبلغ" });
    // محل آخر لا يستطيع الرد على هذه المحادثة
    expect(await inbox.staffReply(B, saved.conversationId, owner.id, "اختراق")).toBeNull();
  });

  it("قفل المحادثة يمنع ردّين متزامنين", async () => {
    const saved = await widget.addVisitorMessage(A, randomUUID(), "مرحبا");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = fakeClaude(() => text("أهلاً"));
    const orig = slow.client.beta.messages.create.bind(slow.client.beta.messages);
    (slow.client.beta.messages as { create: unknown }).create = async (req: never) => { await gate; return orig(req); };
    const first = agent.processConversation(slow.client, saved.conversationId);
    await new Promise((r) => setTimeout(r, 100));
    await expect(agent.processConversation(fakeClaude([text("ثاني")]).client, saved.conversationId)).rejects.toBeInstanceOf(agent.ConversationBusyError);
    release();
    expect(await first).toMatchObject({ status: "replied" });
  });
});
