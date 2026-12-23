import Anthropic from "@anthropic-ai/sdk";
import type { BusinessContext } from "./context";
import { buildSystemPrompt } from "./prompt";
import { entitlements, type Feature } from "./plans";
import { executeTool, toolsFor, type HandoffReason, type ToolContext } from "./tools";

/** النموذج الافتراضي. claude-opus-5-6 يتطلب احتفاظ Anthropic بالبيانات 30 يوماً؛ غيّره عبر AGENT_MODEL. */
export const DEFAULT_MODEL = "claude-opus-5-6";
const MAX_STEPS = 6;

export type HistoryItem = { role: "customer" | "agent" | "staff"; body: string };
export type ToolCallLog = { name: string; input: unknown; output: string; isError?: boolean };
export type AgentResult = {
  text: string;
  handoff: { reason: HandoffReason; summary: string } | null;
  toolCalls: ToolCallLog[];
  usage: { inputTokens: number; outputTokens: number };
  stopReason: string;
};

export const FALLBACK_REPLY = "شكراً لتواصلك. سأحوّل رسالتك إلى أحد الموظفين وسيرد عليك قريباً.";

/** يحوّل سجل المحادثة المخزّن إلى رسائل API: العميل = user، الوكيل والموظف = assistant. */
export function toApiMessages(history: HistoryItem[]): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Anthropic.Beta.BetaMessageParam[] = history
    .filter((h) => h.body.trim())
    .map((h) => h.role === "customer"
      ? { role: "user", content: h.body }
      : { role: "assistant", content: h.role === "staff" ? `[موظف] ${h.body}` : h.body });
  // يجب أن تبدأ المحادثة برسالة من المستخدم (مثلاً إن بدأها المحل بتذكير)
  if (msgs[0]?.role === "assistant") msgs.unshift({ role: "user", content: "(بدأ المحل هذه المحادثة)" });
  return msgs;
}

function nowLine(tz: string, now: Date) {
  const f = new Intl.DateTimeFormat("ar-u-ca-gregory-nu-latn", { timeZone: tz, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `الوقت الحالي في المحل: ${f.format(now)}.`;
}

/**
 * حلقة وكيل الردود: يرسل المحادثة إلى Claude، ينفّذ الأدوات التي يطلبها، ويكرر حتى يكتب رداً.
 * داخل الحلقة نضيف كل رد كاملاً كما هو (append-only). بين رسائل العميل نعيد بناء السجل نصاً فقط،
 * فلا نعيد إرسال كتل التفكير من دورات سابقة.
 */
export async function runAgent(opts: {
  client: Anthropic;
  ctx: BusinessContext;
  history: HistoryItem[];
  model?: string;
  now?: Date;
  /** العميل والمحادثة الحاليان (للحجز). بدونهما تعمل أدوات الحجز في وضع التجربة. */
  customerId?: string | null;
  conversationId?: string | null;
  dryRun?: boolean;
  /** يتجاوز مزايا الباقة (الاختبارات). الافتراضي: من اشتراك المحل. */
  features?: ReadonlySet<Feature>;
}): Promise<AgentResult> {
  const { client, ctx } = opts;
  const features = opts.features ?? entitlements(ctx.business, opts.now).features;
  const tools = toolsFor(features);
  const model = opts.model ?? process.env.AGENT_MODEL ?? DEFAULT_MODEL;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...toApiMessages(opts.history),
    { role: "system", content: nowLine(ctx.business.timezone, opts.now ?? new Date()) },
  ];
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: buildSystemPrompt(ctx, features), cache_control: { type: "ephemeral" } },
  ];
  const toolCtx: ToolContext = {
    businessId: ctx.business.id, customerId: opts.customerId ?? null, conversationId: opts.conversationId ?? null,
    dryRun: opts.dryRun ?? !opts.customerId, now: opts.now, features,
  };
  const toolCalls: ToolCallLog[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let handoff: AgentResult["handoff"] = null;
  let schemaRetries = 0;

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      tools,
      messages,
    });
    usage.inputTokens += res.usage.input_tokens + (res.usage.cache_creation_input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0);
    usage.outputTokens += res.usage.output_tokens;

    const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();

    switch (res.stop_reason) {
      case "end_turn":
      case "stop_sequence":
        return { text: text || FALLBACK_REPLY, handoff: text ? handoff : handoff ?? { reason: "unknown", summary: "لم يكتب الوكيل رداً" }, toolCalls, usage, stopReason: res.stop_reason };
      case "refusal":
        return { text: FALLBACK_REPLY, handoff: { reason: "refusal", summary: "رفض النموذج الرد على هذه الرسالة" }, toolCalls, usage, stopReason: res.stop_reason };
      case "schema_enforcement_failed":
        // لا ننفّذ أي أداة من هذا الرد؛ نعيد نفس الطلب مرة واحدة
        if (schemaRetries++ < 1) continue;
        return { text: FALLBACK_REPLY, handoff: { reason: "unknown", summary: "تعذّر على الوكيل استدعاء أداة بشكل صحيح" }, toolCalls, usage, stopReason: res.stop_reason };
      case "tool_use":
        break;
      default:
        // max_tokens وغيره: نستخدم النص إن وُجد ونحوّل لموظف
        return { text: text || FALLBACK_REPLY, handoff: handoff ?? { reason: "unknown", summary: `توقف الوكيل (${res.stop_reason})` }, toolCalls, usage, stopReason: String(res.stop_reason) };
    }

    messages.push({ role: "assistant", content: res.content });
    const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    const outcomes = await Promise.all(uses.map((u) => executeTool(toolCtx, u.name, u.input)));
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = uses.map((u, i) => {
      const o = outcomes[i];
      toolCalls.push({ name: u.name, input: u.input, output: o.content, isError: o.isError });
      if (o.handoff) handoff = o.handoff;
      return { type: "tool_result", tool_use_id: u.id, content: o.content, is_error: o.isError };
    });
    messages.push({ role: "user", content: results });
  }

  return { text: FALLBACK_REPLY, handoff: handoff ?? { reason: "unknown", summary: "تجاوز الوكيل عدد الخطوات المسموح" }, toolCalls, usage, stopReason: "max_steps" };
}
