/** Turns what the owner said into an email or a short message. No tools: it only writes, a person sends. */
import type Anthropic from "@anthropic-ai/sdk";
import { LOCALE_ENGLISH, type Locale } from "@wakeelak/i18n";
import { DEFAULT_MODEL } from "./run-agent";

export type ComposeKind = "email" | "message";
export type Composed = {
  /** null when the model gave nothing usable */
  draft: { subject: string; body: string; recipient: string } | null;
  usage: { inputTokens: number; outputTokens: number };
};

export async function composeMessage(client: Anthropic, o: {
  business: { name: string; type: string }; kind: ComposeKind; instruction: string; language: Locale; today: string;
}): Promise<Composed> {
  const res = await client.beta.messages.create({
    model: process.env.AGENT_MODEL ?? DEFAULT_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `You write for the owner of the business "${o.business.name}" (${o.business.type}). Today is ${o.today}.
The owner dictated what they want to say, often quickly and with speech recognition mistakes. Write it as ${o.kind === "email"
      ? `an email: a short subject, a greeting, plain short paragraphs and a sign-off with "${o.business.name}"`
      : "a short friendly text message (WhatsApp or SMS): no subject, no formal sign-off"}.
Write in ${LOCALE_ENGLISH[o.language]}, unless the owner asks for another language.
Say only what the owner said: never add prices, dates, times, promises or reasons of your own.
"recipient" is the name or email address of the person it is for, exactly as the owner said it, or an empty string.`,
    messages: [{ role: "user", content: o.instruction }],
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object", additionalProperties: false, required: ["recipient", "subject", "body"],
          properties: { recipient: { type: "string" }, subject: { type: "string" }, body: { type: "string" } },
        },
      },
    },
  });
  const usage = {
    inputTokens: res.usage.input_tokens + (res.usage.cache_creation_input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0),
    outputTokens: res.usage.output_tokens,
  };
  if (res.stop_reason !== "end_turn") return { draft: null, usage };
  try {
    const out = JSON.parse(res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("")) as Record<string, unknown>;
    const body = String(out.body ?? "").trim().slice(0, 5000);
    return {
      draft: body ? { body, subject: String(out.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 200), recipient: String(out.recipient ?? "").trim().slice(0, 100) } : null,
      usage,
    };
  } catch {
    return { draft: null, usage };
  }
}
