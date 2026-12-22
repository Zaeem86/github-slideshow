import type Anthropic from "@anthropic-ai/sdk";
import { searchKnowledge } from "./knowledge";

export const HANDOFF_REASONS = ["complaint", "refund", "payment_claim", "unknown", "customer_request"] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number] | "refusal";

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_knowledge",
    description: "يبحث في معلومات المحل (الموقع، السياسات، طرق الدفع، العروض، تفاصيل الخدمات، الأسئلة الشائعة). استخدمه قبل الإجابة عن أي شيء غير موجود في تعليماتك. اكتب استعلاماً قصيراً بكلمات مفتاحية.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "كلمات البحث، مثل: موقع المحل، سياسة الإلغاء، الدفع بالبطاقة" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description: "يحوّل المحادثة إلى موظف بشري في المحل ويوقف ردودك الآلية عليها. استخدمه للشكاوى وطلبات الاسترداد وادعاءات الدفع وطلب التحدث مع شخص، أو عندما لا تجد الجواب.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string", enum: [...HANDOFF_REASONS] },
        summary: { type: "string", description: "ملخص من جملة واحدة لما يحتاجه العميل، يقرؤه الموظف" },
      },
      required: ["reason", "summary"],
      additionalProperties: false,
    },
  },
];

export type ToolOutcome = { content: string; isError?: boolean; handoff?: { reason: HandoffReason; summary: string } };

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** ينفّذ أداة طلبها النموذج. المدخلات تُعامل كبيانات غير موثوقة. */
export async function executeTool(businessId: string, name: string, input: unknown): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  if (name === "search_knowledge") {
    if (!isStr(args.query)) return { content: "query مطلوب", isError: true };
    const hits = await searchKnowledge(businessId, args.query.slice(0, 300));
    if (!hits.length) return { content: "لا توجد نتائج في معلومات المحل لهذا السؤال." };
    return { content: hits.map((h, i) => `[${i + 1}] ${h.title ? `${h.title}\n` : ""}${h.text}`).join("\n\n") };
  }
  if (name === "handoff_to_human") {
    const reason = (HANDOFF_REASONS as readonly string[]).includes(args.reason as string) ? (args.reason as HandoffReason) : "unknown";
    const summary = isStr(args.summary) ? args.summary.slice(0, 500) : "العميل يحتاج موظفاً";
    return {
      content: "تم تحويل المحادثة إلى موظف. أخبر العميل باختصار أن أحد الموظفين سيرد عليه قريباً، ولا تعِده بنتيجة.",
      handoff: { reason, summary },
    };
  }
  return { content: `أداة غير معروفة: ${name}`, isError: true };
}
