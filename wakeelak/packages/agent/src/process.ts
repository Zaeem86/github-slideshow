import type Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { channels, conversations, customers, db, handoffs, messages, pool, usage } from "@wakeelak/db";
import { canStartConversation, entitlements, usageMonth } from "./plans";
import { normalizeArabic } from "@wakeelak/db/arabic";
import { loadBusinessContext } from "./context";
import { FALLBACK_REPLY, runAgent, type HistoryItem } from "./run-agent";

export class ConversationBusyError extends Error {
  constructor() { super("conversation is being processed"); }
}

const HISTORY_LIMIT = 30;

export type ProcessResult =
  | { status: "skipped"; reason: "not_found" | "not_bot" | "already_answered" | "plan" }
  | { status: "replied"; messageId: string; handoff: boolean };

/** كلمات إيقاف التذكيرات وإعادتها. تُعالَج مباشرة دون نموذج حتى تكون مضمونة. */
const OPT_OUT = new Set(["ايقاف", "وقف", "ايقاف التذكيرات", "stop", "unsubscribe"]);
const OPT_IN = new Set(["تشغيل", "تشغيل التذكيرات", "start"]);
export const OPT_OUT_REPLY = "تم إيقاف التذكيرات. لن تصلك رسائل تذكير منا بعد الآن. إن أردت إعادتها اكتب «تشغيل».";
export const OPT_IN_REPLY = "تم تشغيل التذكيرات من جديد.";

export function optKeyword(text: string): "out" | "in" | null {
  const n = normalizeArabic(text).trim().replace(/\s+/g, " ");
  if (OPT_OUT.has(n)) return "out";
  if (OPT_IN.has(n)) return "in";
  return null;
}

/**
 * يرد الوكيل على آخر رسالة عميل في المحادثة ويحفظ الرد.
 * قفل استشاري في PostgreSQL يمنع ردّين متزامنين على نفس المحادثة؛ إن كانت مشغولة نرمي
 * ConversationBusyError فيعيد الطابور المحاولة لاحقاً.
 */
export async function processConversation(client: Anthropic, conversationId: string): Promise<ProcessResult> {
  const lockConn = await pool.connect();
  try {
    const { rows } = await lockConn.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtext($1)) as ok", [conversationId]);
    if (!rows[0]?.ok) throw new ConversationBusyError();
    try {
      return await processLocked(client, conversationId);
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

  const keyword = optKeyword(history.at(-1)!.body);
  if (keyword) {
    return db.transaction(async (tx) => {
      await tx.update(customers).set({ optOut: keyword === "out" }).where(eq(customers.id, conv.customerId));
      const [msg] = await tx.insert(messages).values({ businessId: conv.businessId, conversationId, role: "agent", body: keyword === "out" ? OPT_OUT_REPLY : OPT_IN_REPLY }).returning({ id: messages.id });
      await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));
      return { status: "replied" as const, messageId: msg.id, handoff: false };
    });
  }

  const ctx = await loadBusinessContext(conv.businessId);
  if (!ctx) return { status: "skipped", reason: "not_found" };

  // حدود الباقة: لا نستدعي النموذج إن كان الاشتراك متوقفاً، أو القناة خارج الباقة،
  // أو استُنفدت محادثات الشهر (المحادثات التي بدأت قبل ذلك تكمل).
  const [answered] = await db.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "agent"))).limit(1);
  const ent = entitlements(ctx.business);
  let blocked: string | null = null;
  // silent: لا نرسل للعميل شيئاً (لا اشتراك، أو القناة خارج الباقة)؛ الموظفون يرون الرسالة في الصندوق
  let silent = true;
  if (!ent.active) blocked = "الاشتراك غير فعّال، فلم يرد الوكيل";
  else if (conv.channelId) {
    const [ch] = await db.select({ kind: channels.kind }).from(channels).where(eq(channels.id, conv.channelId)).limit(1);
    if (ch?.kind === "whatsapp" && !ent.features.has("whatsapp")) blocked = `واتساب غير متاح في باقة «${ent.plan.name}»، فلم يرد الوكيل`;
  }
  if (!blocked && !answered) {
    const can = await canStartConversation(ctx.business);
    if (!can.ok) silent = false;
    if (!can.ok) blocked = `استُنفدت محادثات الشهر في باقة «${ent.plan.name}» (${ent.plan.conversations})، فلم يرد الوكيل`;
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
      const [msg] = await tx.insert(messages).values({ businessId: conv.businessId, conversationId, role: "agent", body: FALLBACK_REPLY }).returning({ id: messages.id });
      await tx.update(conversations).set({ lastMessageAt: new Date(), status: "needs_human" }).where(eq(conversations.id, conversationId));
      await tx.insert(handoffs).values({ businessId: conv.businessId, conversationId, reason: "plan_limit", summary: reason });
      return { status: "replied" as const, messageId: msg.id, handoff: true };
    });
  }

  const result = await runAgent({ client, ctx, history, customerId: conv.customerId, conversationId, features: ent.features });

  return db.transaction(async (tx) => {
    const firstReply = answered;
    const [msg] = await tx.insert(messages).values({
      businessId: conv.businessId, conversationId, role: "agent", body: result.text,
      toolCalls: result.toolCalls.length ? result.toolCalls : null,
    }).returning({ id: messages.id });

    await tx.update(conversations).set({
      lastMessageAt: new Date(),
      ...(result.handoff ? { status: "needs_human" as const } : {}),
    }).where(eq(conversations.id, conversationId));

    if (result.handoff) {
      await tx.insert(handoffs).values({ businessId: conv.businessId, conversationId, reason: result.handoff.reason, summary: result.handoff.summary });
    }

    const month = usageMonth();
    await tx.insert(usage).values({
      businessId: conv.businessId, month, conversations: firstReply ? 0 : 1,
      inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens,
    }).onConflictDoUpdate({
      target: [usage.businessId, usage.month],
      set: {
        conversations: sql`${usage.conversations} + ${firstReply ? 0 : 1}`,
        inputTokens: sql`${usage.inputTokens} + ${result.usage.inputTokens}`,
        outputTokens: sql`${usage.outputTokens} + ${result.usage.outputTokens}`,
      },
    });
    return { status: "replied" as const, messageId: msg.id, handoff: !!result.handoff };
  });
}

/** سجل المحادثة للعرض (اللوحة والودجت). */
export function conversationMessages(conversationId: string) {
  return db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt));
}
