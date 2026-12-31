import { describe, expect, it } from "vitest";
import { buildSystemPrompt, fallbackReply, runAgent, searchTokens, splitPasted, toApiMessages, TOOLS, type BusinessContext } from "@wakeelak/agent";
import { normalizeArabic } from "@wakeelak/db/arabic";
import { fakeClaude, text, tool } from "./fake-claude";

const ctx: BusinessContext = {
  business: {
    id: "00000000-0000-0000-0000-000000000001", name: "صالون لمسة", type: "صالون", timezone: "Asia/Riyadh", currency: "SAR", locale: "ar",
    phone: null, tone: "friendly", palette: "blue", internal: false, notifyEvents: [], notifyWho: "managers", agentInstructions: "لا تعطِ خصومات", plan: "trial", subscriptionStatus: "trialing", trialEndsAt: new Date(Date.now() + 7 * 86400e3), currentPeriodEnd: null, stripeCustomerId: null, stripeSubscriptionId: null, remindersEnabled: true, invoiceRemindersEnabled: true, paymentInstructions: null, calendarToken: "x", termsVersion: null, termsAcceptedAt: null, dailyBriefEnabled: true, dailyBriefHour: 7, lastBriefOn: null, reviewRequestsEnabled: false, reviewUrl: null, approvalMode: false, draftNoticeAt: null, handoffAlerts: "managers", handoffNoticeAt: null, assistantName: null, backdrop: "cyan", createdAt: new Date(),
  },
  services: [{ name: "قص شعر", priceMinor: 6000, durationMin: 30, description: null }],
  hours: [{ weekday: 5, opens: "16:00:00", closes: "23:00:00" }],
};

describe("توحيد النص العربي والبحث", () => {
  it("يوحّد الألف والتاء المربوطة والتشكيل والأرقام", () => {
    expect(normalizeArabic("أَهلاً بالإدارة ٤٥")).toBe("اهلا بالاداره 45");
  });
  it("يحذف الكلمات الشائعة و«ال» التعريف", () => {
    expect(searchTokens("كم سعر الصبغة عندكم؟")).toEqual(["سعر", "صبغه"]);
  });
  it("يطوي الحروف المشكّلة اللاتينية ويحذف الكلمات الشائعة بالفنلندية والسويدية والإنجليزية", () => {
    expect(normalizeArabic("Missä te sijaitsette? PÄIVÄÄ")).toBe("missa te sijaitsette paivaa");
    expect(searchTokens("Missä te sijaitsette, voinko maksaa kortilla?")).toEqual(["sijaits", "maksaa", "kort"]);
    expect(searchTokens("Var ligger ni? Kan jag betala med kort?")).toEqual(["ligger", "betala", "med", "kort"]);
    expect(searchTokens("Where are you located?")).toEqual(["loca"]);
  });
  it("يقسم النص الملصوق عند الأسطر الفارغة", () => {
    expect(splitPasted("فقرة أولى\n\n\nفقرة ثانية\nسطرها الثاني")).toEqual(["فقرة أولى", "فقرة ثانية\nسطرها الثاني"]);
  });
});

describe("تعليمات النظام والسجل", () => {
  it("تحتوي الخدمات والساعات وتعليمات المالك، ولا تحتوي وقتاً متغيراً", () => {
    const p = buildSystemPrompt(ctx);
    expect(p).toContain("قص شعر: 60 SAR, 30 min");
    expect(p).toContain("Friday: 16:00–23:00");
    expect(p).toContain("Saturday: closed");
    expect(p).toContain("reply in Arabic");
    expect(p).toContain("لا تعطِ خصومات");
    expect(buildSystemPrompt(ctx)).toBe(p); // ثابتة لكل طلب (ذاكرة التخزين المؤقت)
  });
  it("الموظف يظهر كـ assistant مع وسم، وتبدأ المحادثة دائماً بالمستخدم", () => {
    const m = toApiMessages([{ role: "staff", body: "تذكير بموعدك" }, { role: "customer", body: "شكراً" }]);
    expect(m.map((x) => x.role)).toEqual(["user", "assistant", "user"]);
    expect(m[1].content).toBe("[Staff] تذكير بموعدك");
  });
  it("محل فنلندي: يرد الوكيل بلغة العميل، والفنلندية إن لم تتضح", () => {
    const fi = { ...ctx, business: { ...ctx.business, locale: "fi", currency: "EUR", timezone: "Europe/Helsinki" } };
    expect(buildSystemPrompt(fi)).toContain("Always reply in the language the customer writes in");
    expect(buildSystemPrompt(fi)).toContain("reply in Finnish");
    expect(fallbackReply("fi")).not.toBe(fallbackReply("en"));
  });
  it("كل الأدوات strict ومخططاتها مغلقة", () => {
    for (const t of TOOLS) {
      expect(t.strict).toBe(true);
      expect((t.input_schema as { additionalProperties?: boolean }).additionalProperties).toBe(false);
    }
  });
});

describe("حلقة الوكيل", () => {
  const history = [{ role: "customer" as const, body: "أبي أشتكي على الموظفة" }];

  it("رد مباشر بدون أدوات", async () => {
    const { client, requests } = fakeClaude([text("أهلاً بك!")]);
    const r = await runAgent({ client, ctx, history, model: "test-model" });
    expect(r).toMatchObject({ text: "أهلاً بك!", handoff: null, stopReason: "end_turn" });
    const req = requests[0];
    expect(req.model).toBe("test-model");
    expect(req.fallbacks).toBe("default");
    expect(req.betas).toContain("server-side-fallback-2026-07-01");
    expect(req.output_config).toEqual({ effort: "low" });
    // الوقت في رسالة نظام أخيرة لا في تعليمات النظام
    expect(req.messages.at(-1)?.role).toBe("system");
  });

  it("التحويل لموظف: ينفّذ الأداة ثم يكتب رداً للعميل، ويحفظ السبب", async () => {
    const { client, requests } = fakeClaude([
      tool("handoff_to_human", { reason: "complaint", summary: "شكوى على موظفة" }),
      text("آسفين جداً، سيتواصل معك أحد الموظفين قريباً."),
    ]);
    const r = await runAgent({ client, ctx, history });
    expect(r.handoff).toEqual({ reason: "complaint", summary: "شكوى على موظفة" });
    expect(r.text).toContain("سيتواصل");
    expect(r.toolCalls).toHaveLength(1);
    // الطلب الثاني يحمل رد المساعد كاملاً ثم نتيجة الأداة (إضافة فقط)
    const second = requests[1].messages;
    expect(second.at(-2)?.role).toBe("assistant");
    expect(JSON.stringify(second.at(-1))).toContain("tool_result");
    expect(requests[1].messages.slice(0, 2)).toEqual(requests[0].messages.slice(0, 2));
  });

  it("الرفض يتحول إلى رد مهذب وتحويل لموظف", async () => {
    const { client } = fakeClaude([{ stop: "refusal", content: [] }]);
    const r = await runAgent({ client, ctx, history });
    expect(r.text).toBe(fallbackReply("ar"));
    expect(r.handoff?.reason).toBe("refusal");
  });

  it("فشل مطابقة المخطط: لا ينفّذ الأدوات ويعيد المحاولة مرة", async () => {
    const { client, requests } = fakeClaude([
      { stop: "schema_enforcement_failed", content: [{ type: "tool_use", id: "x", name: "handoff_to_human", input: {} }] },
      text("تمام"),
    ]);
    const r = await runAgent({ client, ctx, history });
    expect(r).toMatchObject({ text: "تمام", handoff: null, toolCalls: [] });
    expect(requests[1].messages).toEqual(requests[0].messages);
  });

  it("أداة غير معروفة تعود كخطأ للنموذج ولا تنهار الحلقة", async () => {
    const { client } = fakeClaude([tool("delete_everything", {}), text("لا أستطيع ذلك")]);
    const r = await runAgent({ client, ctx, history });
    expect(r.toolCalls[0]).toMatchObject({ name: "delete_everything", isError: true });
    expect(r.text).toBe("لا أستطيع ذلك");
  });

  it("لا تدور الحلقة للأبد", async () => {
    const { client, requests } = fakeClaude(() => tool("handoff_to_human", { reason: "unknown", summary: "x" }));
    const r = await runAgent({ client, ctx, history });
    expect(r.stopReason).toBe("max_steps");
    expect(requests.length).toBe(6);
  });
});
