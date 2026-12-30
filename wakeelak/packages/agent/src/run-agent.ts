import Anthropic from "@anthropic-ai/sdk";
import { msg, toLocale, translator, type Locale } from "@wakeelak/i18n";
import type { DraftAction } from "@wakeelak/db";
import type { BusinessContext } from "./context";
import { buildSystemPrompt } from "./prompt";
import { entitlements, type Feature } from "./plans";
import { executeTool, toolsFor, type HandoffReason, type ToolContext } from "./tools";

/** Default model. claude-opus-5-6 requires 30-day data retention at Anthropic; change it with AGENT_MODEL. */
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
  /** Approval mode: calendar changes to make if the reply is approved */
  actions?: DraftAction[];
};

/** Sent when the agent can't answer; in the business's customer language. */
export const fallbackReply = (locale: Locale | string) => translator(toLocale(locale))("agent.fallback");

/** Turns the stored conversation into API messages: customer = user, assistant and staff = assistant. */
export function toApiMessages(history: HistoryItem[]): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Anthropic.Beta.BetaMessageParam[] = history
    .filter((h) => h.body.trim())
    .map((h) => h.role === "customer"
      ? { role: "user", content: h.body }
      : { role: "assistant", content: h.role === "staff" ? `[Staff] ${h.body}` : h.body });
  // The conversation must start with a user message (e.g. when the business started it with a reminder)
  if (msgs[0]?.role === "assistant") msgs.unshift({ role: "user", content: "(The business started this conversation)" });
  return msgs;
}

function nowLine(tz: string, now: Date) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return `Current time at the business: ${f.format(now)} (${tz}); today is ${iso}.`;
}

/** Only validated values go in here (see DraftAction.info), never text written by the model or the customer. */
function unsentNote(unsent: DraftAction[] | undefined) {
  if (!unsent?.length) return "";
  const list = unsent.map((a) => `- ${a.name}: ${JSON.stringify(a.info)}${typeof a.input.appointment_id === "string" ? ` booking id ${a.input.appointment_id}` : ""}`).join("\n");
  return `\n\nYour previous reply was never sent, and these changes prepared with it have NOT been made:\n${list}\nYour new reply replaces it and must answer all of the customer's unanswered messages. Call the tool again for every change that should still happen.`;
}

/**
 * The reply-agent loop: sends the conversation to Claude, runs the tools it asks for, and repeats until it writes a reply.
 * Inside the loop each response is appended whole (append-only). Between customer messages the history is rebuilt
 * as plain text, so thinking blocks from earlier turns are not resent.
 */
export async function runAgent(opts: {
  client: Anthropic;
  ctx: BusinessContext;
  history: HistoryItem[];
  model?: string;
  now?: Date;
  /** Current customer and conversation (for bookings). Without them the booking tools run in dry-run mode. */
  customerId?: string | null;
  conversationId?: string | null;
  dryRun?: boolean;
  /** Approval mode: don't change the calendar, return the changes as actions */
  defer?: boolean;
  /** Changes prepared for an earlier reply that was never sent; this reply replaces it */
  unsent?: DraftAction[];
  channel?: "chat" | "email";
  /** Overrides plan features (tests). Default: from the business's subscription. */
  features?: ReadonlySet<Feature>;
}): Promise<AgentResult> {
  const { client, ctx } = opts;
  const features = opts.features ?? entitlements(ctx.business, opts.now).features;
  const t = translator(toLocale(ctx.business.locale));
  const FALLBACK_REPLY = t("agent.fallback");
  const tools = toolsFor(features);
  const model = opts.model ?? process.env.AGENT_MODEL ?? DEFAULT_MODEL;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...toApiMessages(opts.history),
    { role: "system", content: nowLine(ctx.business.timezone, opts.now ?? new Date()) + unsentNote(opts.unsent) },
  ];
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: buildSystemPrompt(ctx, features, opts.channel), cache_control: { type: "ephemeral" } },
  ];
  const toolCtx: ToolContext = {
    businessId: ctx.business.id, customerId: opts.customerId ?? null, conversationId: opts.conversationId ?? null,
    dryRun: opts.dryRun ?? !opts.customerId, now: opts.now, features, defer: opts.defer,
  };
  const actions: DraftAction[] = [];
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
        return { text: text || FALLBACK_REPLY, handoff: text ? handoff : handoff ?? { reason: "unknown", summary: msg("agent.noReply") }, toolCalls, actions, usage, stopReason: res.stop_reason };
      case "refusal":
        return { text: FALLBACK_REPLY, handoff: { reason: "refusal", summary: msg("agent.refused") }, toolCalls, actions, usage, stopReason: res.stop_reason };
      case "schema_enforcement_failed":
        // run none of this response's tools; resend the same request once
        if (schemaRetries++ < 1) continue;
        return { text: FALLBACK_REPLY, handoff: { reason: "unknown", summary: msg("agent.toolFailed") }, toolCalls, actions, usage, stopReason: res.stop_reason };
      case "tool_use":
        break;
      default:
        // max_tokens and others: use the text if any and hand over to staff
        return { text: text || FALLBACK_REPLY, handoff: handoff ?? { reason: "unknown", summary: msg("agent.stopped", { reason: String(res.stop_reason) }) }, toolCalls, actions, usage, stopReason: String(res.stop_reason) };
    }

    messages.push({ role: "assistant", content: res.content });
    const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    const outcomes = await Promise.all(uses.map((u) => executeTool(toolCtx, u.name, u.input)));
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = uses.map((u, i) => {
      const o = outcomes[i];
      toolCalls.push({ name: u.name, input: u.input, output: o.content, isError: o.isError });
      if (o.handoff) handoff = o.handoff;
      const same = (a: DraftAction) => a.name === o.action!.name && JSON.stringify(a.info) === JSON.stringify(o.action!.info);
      if (o.action && !actions.some(same)) actions.push(o.action);
      return { type: "tool_result", tool_use_id: u.id, content: o.content, is_error: o.isError };
    });
    messages.push({ role: "user", content: results });
  }

  return { text: FALLBACK_REPLY, handoff: handoff ?? { reason: "unknown", summary: msg("agent.maxSteps") }, toolCalls, actions, usage, stopReason: "max_steps" };
}
