import type Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { channels, conversations, customers, db, emailAccounts, emails, handoffs, messages, lockPool, replyDrafts, usage } from "@wakeelak/db";
import { canStartConversation, entitlements, usageMonth } from "./plans";
import { normalizeArabic } from "@wakeelak/db/arabic";
import { loadBusinessContext } from "./context";
import { msg as encode, toLocale, translator } from "@wakeelak/i18n";
import { fallbackReply, runAgent, type HistoryItem } from "./run-agent";

export class ConversationBusyError extends Error {
  constructor() { super("conversation is being processed"); }
}

const HISTORY_LIMIT = 30;

export type ProcessResult =
  | { status: "skipped"; reason: "not_found" | "not_bot" | "already_answered" | "plan" }
  | { status: "replied"; messageId: string; handoff: boolean }
  | { status: "drafted"; draftId: string; businessId: string; handoff: boolean };

/** Keywords that stop and restart reminders, in every language. Handled directly, without the model, so they always work. */
const OPT_OUT = new Set(["ايقاف", "وقف", "ايقاف التذكيرات", "stop", "unsubscribe", "lopeta", "stoppaa", "stoppa", "avsluta", "avregistrera"]);
const OPT_IN = new Set(["تشغيل", "تشغيل التذكيرات", "start", "aloita", "starta"]);
/** Replies in the business's customer language; they name that language's restart keyword. */
export const optOutReply = (locale: string) => translator(toLocale(locale))("opt.outReply");
export const optInReply = (locale: string) => translator(toLocale(locale))("opt.inReply");

export function optKeyword(text: string): "out" | "in" | null {
  const n = normalizeArabic(text).trim().replace(/\s+/g, " ");
  if (OPT_OUT.has(n)) return "out";
  if (OPT_IN.has(n)) return "in";
  return null;
}

/**
 * The agent answers the last customer message in the conversation and saves the reply,
 * or, in approval mode, saves it as a draft for the team.
 * A PostgreSQL advisory lock prevents two simultaneous replies in one conversation; if it is busy we throw
 * ConversationBusyError and the queue retries later.
 */
export async function processConversation(client: Anthropic, conversationId: string): Promise<ProcessResult> {
  return withConversationLock(conversationId, () => processLocked(client, conversationId));
}

/** Runs fn holding the conversation's advisory lock, or throws ConversationBusyError. */
export async function withConversationLock<R>(conversationId: string, fn: () => Promise<R>): Promise<R> {
  const lockConn = await lockPool.connect();
  try {
    const { rows } = await lockConn.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtext($1)) as ok", [conversationId]);
    if (!rows[0]?.ok) throw new ConversationBusyError();
    try {
      return await fn();
    } finally {
      await lockConn.query("select pg_advisory_unlock(hashtext($1))", [conversationId]);
    }
  } finally {
    lockConn.release();
  }
}

async function processLocked(client: Anthropic, conversationId: string): Promise<ProcessResult> {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!conv) return { status: "skipped", reason: "not_found" };
  if (conv.status !== "bot") return { status: "skipped", reason: "not_bot" };

  const recent = await db.select({ role: messages.role, body: messages.body })
    .from(messages).where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt)).limit(HISTORY_LIMIT);
  const history = recent.reverse().filter((m): m is HistoryItem => m.role !== "system");
  if (history.at(-1)?.role !== "customer") return { status: "skipped", reason: "already_answered" };

  const ctx = await loadBusinessContext(conv.businessId);
  if (!ctx) return { status: "skipped", reason: "not_found" };

  // the latest email of an email conversation, and whether the owner lets replies go out by themselves
  const [mail] = await db.select({ autoReply: emailAccounts.autoReply, automated: emails.automated, from: emails.fromAddress, replyTo: emails.replyTo })
    .from(emails).innerJoin(emailAccounts, eq(emailAccounts.id, emails.accountId))
    .where(eq(emails.conversationId, conversationId)).orderBy(desc(emails.receivedAt)).limit(1);

  const keyword = mail ? null : optKeyword(history.at(-1)!.body);
  if (keyword) {
    return db.transaction(async (tx) => {
      await tx.update(customers).set({ optOut: keyword === "out" }).where(eq(customers.id, conv.customerId));
      const [msg] = await tx.insert(messages).values({ businessId: conv.businessId, conversationId, role: "agent", body: keyword === "out" ? optOutReply(ctx.business.locale) : optInReply(ctx.business.locale) }).returning({ id: messages.id });
      await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));
      return { status: "replied" as const, messageId: msg.id, handoff: false };
    });
  }

  // Plan limits: don't call the model if the subscription is inactive, the channel isn't in the plan,
  // or the month's conversations are used up (conversations that started before that carry on).
  const [answered] = await db.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "agent"))).limit(1);
  const ent = entitlements(ctx.business);
  let blocked: string | null = null;
  // silent: send the customer nothing (no subscription, or channel not in plan); staff see the message in the inbox
  let silent = true;
  if (!ent.active) blocked = encode("agent.blockedInactive");
  else if (conv.channelId) {
    const [ch] = await db.select({ kind: channels.kind }).from(channels).where(eq(channels.id, conv.channelId)).limit(1);
    if (ch?.kind === "whatsapp" && !ent.features.has("whatsapp")) blocked = encode("agent.blockedWhatsapp", { plan: `@${ent.plan.name}` });
    if (ch?.kind === "email" && !ent.features.has("email")) blocked = encode("agent.blockedEmail", { plan: `@${ent.plan.name}` });
  }
  const counted = !!answered || conv.agentCounted;
  if (!blocked && !counted) {
    const can = await canStartConversation(ctx.business);
    if (!can.ok) silent = !!mail; // by email nothing goes out that nobody asked for
    if (!can.ok) blocked = encode("agent.blockedQuota", { plan: `@${ent.plan.name}`, count: ent.plan.conversations });
  }
  if (blocked) {
    const reason = blocked;
    if (silent) {
      await db.transaction(async (tx) => {
        await tx.update(conversations).set({ status: "needs_human" }).where(eq(conversations.id, conversationId));
        await tx.insert(handoffs).values({ businessId: conv.businessId, conversationId, reason: "plan_limit", summary: reason });
      });
      return { status: "skipped", reason: "plan" };
    }
    return db.transaction(async (tx) => {
      const [msg] = await tx.insert(messages).values({ businessId: conv.businessId, conversationId, role: "agent", body: fallbackReply(ctx.business.locale) }).returning({ id: messages.id });
      await tx.update(conversations).set({ lastMessageAt: new Date(), status: "needs_human" }).where(eq(conversations.id, conversationId));
      await tx.insert(handoffs).values({ businessId: conv.businessId, conversationId, reason: "plan_limit", summary: reason });
      return { status: "replied" as const, messageId: msg.id, handoff: true };
    });
  }

  const [waiting] = await db.select({ actions: replyDrafts.actions }).from(replyDrafts).where(eq(replyDrafts.conversationId, conversationId)).limit(1);
  // Email waits for approval unless the owner chose otherwise, and never answers a machine or a redirected reply
  const hold = ctx.business.approvalMode || (!!mail && !(mail.autoReply && await safeToAutoReply(conversationId, mail)));
  const result = await runAgent({
    client, ctx, history, customerId: conv.customerId, conversationId, features: ent.features, unsent: waiting?.actions,
    // a sender's address can be forged, so calendar changes asked for by email always wait for the team
    defer: hold || !!mail, channel: mail ? "email" : "chat",
  });
  const approval = hold || (!!mail && !!result.actions?.length);

  return db.transaction(async (tx) => {
    const reply = {
      businessId: conv.businessId, conversationId, body: result.text,
      toolCalls: result.toolCalls.length ? result.toolCalls : null,
    };
    // the team may have taken over or closed the conversation while the reply was being written: no draft then
    const [current] = await tx.select({ status: conversations.status }).from(conversations).where(eq(conversations.id, conversationId)).for("update");
    const dropped = approval && (current.status === "human" || current.status === "closed");
    // whatever was waiting is replaced by this reply
    await tx.delete(replyDrafts).where(eq(replyDrafts.conversationId, conversationId));
    const [saved] = dropped ? [{ id: "" }] : approval
      ? await tx.insert(replyDrafts).values({ ...reply, actions: result.actions ?? [] }).returning({ id: replyDrafts.id })
      : await tx.insert(messages).values({ ...reply, role: "agent" }).returning({ id: messages.id });

    await tx.update(conversations).set({
      lastMessageAt: new Date(),
      agentCounted: true,
      ...(result.handoff && !dropped ? { status: "needs_human" as const } : {}),
    }).where(eq(conversations.id, conversationId));

    if (result.handoff && !dropped) {
      await tx.insert(handoffs).values({ businessId: conv.businessId, conversationId, reason: result.handoff.reason, summary: result.handoff.summary });
    }

    const month = usageMonth();
    await tx.insert(usage).values({
      businessId: conv.businessId, month, conversations: counted ? 0 : 1,
      inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens,
    }).onConflictDoUpdate({
      target: [usage.businessId, usage.month],
      set: {
        conversations: sql`${usage.conversations} + ${counted ? 0 : 1}`,
        inputTokens: sql`${usage.inputTokens} + ${result.usage.inputTokens}`,
        outputTokens: sql`${usage.outputTokens} + ${result.usage.outputTokens}`,
      },
    });
    if (dropped) return { status: "skipped" as const, reason: "not_bot" as const };
    return approval
      ? { status: "drafted" as const, draftId: saved.id, businessId: conv.businessId, handoff: !!result.handoff }
      : { status: "replied" as const, messageId: saved.id, handoff: !!result.handoff };
  });
}

/** سجل المحادثة للعرض (اللوحة والودجت). */
export function conversationMessages(conversationId: string) {
  return db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt));
}

/** Auto-replies to one address in a day, so two automatic mail systems can't answer each other for ever */
const AUTO_REPLIES_PER_DAY = 3;

async function safeToAutoReply(conversationId: string, mail: { automated: boolean; from: string; replyTo: string | null }) {
  if (mail.automated || (mail.replyTo && mail.replyTo.toLowerCase() !== mail.from.toLowerCase())) return false;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "agent"), sql`${messages.createdAt} > now() - interval '1 day'`));
  return n < AUTO_REPLIES_PER_DAY;
}
