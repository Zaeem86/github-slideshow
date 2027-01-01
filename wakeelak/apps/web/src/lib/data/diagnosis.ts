/**
 * Why might the assistant not be replying, or replying badly, for one business? Counts, states and error
 * texts only: nothing a customer wrote, so it needs no permission from the owner.
 */
import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { entitlements, usageMonth } from "@wakeelak/agent";
import { mailConfigured } from "@wakeelak/channels";
import {
  businesses, businessHours, calendarConnections, channels, conversations, db, knowledgeChunks, messageFeedback,
  messages, reminders, replyDrafts, services, usage, users,
} from "@wakeelak/db";
import { msg } from "@wakeelak/i18n";
import { queueHealth } from "@wakeelak/queue";
import { STATE_LABEL } from "../labels";

export type Level = "bad" | "warn" | "ok" | "info";
/** `text` and `fix` are encoded messages (see msg()); translate with translateMsg. */
export type Check = { id: string; level: Level; text: string; fix?: string };

const DAY = 86_400_000;
const WAIT_MS = 5 * 60_000;
const ORDER: Record<Level, number> = { bad: 0, warn: 1, info: 2, ok: 3 };
const WORKER_STALE_MS = 5 * 60_000;

/** Conversations the assistant should have answered: the customer spoke last, a while ago, and nothing waits for approval. */
async function unanswered(businessId: string, now: Date) {
  const r = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from conversations c
    join lateral (
      select role, created_at from messages m where m.conversation_id = c.id and m.role <> 'system' order by m.created_at desc limit 1
    ) last on true
    where c.business_id = ${businessId} and c.status = 'bot' and last.role = 'customer'
      and last.created_at < ${new Date(now.getTime() - WAIT_MS)} and last.created_at > ${new Date(now.getTime() - 7 * DAY)}
      and not exists (select 1 from reply_drafts d where d.conversation_id = c.id)`);
  return r.rows[0]?.n ?? 0;
}

async function one(q: Promise<{ n: number }[]>) {
  return (await q)[0]?.n ?? 0;
}

export async function diagnose(businessId: string, now = new Date()) {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b) return null;
  const week = new Date(now.getTime() - 7 * DAY);
  const ent = entitlements(b, now);
  const checks: Check[] = [];
  const add = (id: string, level: Level, text: string, fix?: string) => checks.push({ id, level, text, fix });

  const vars = { plan: `@${ent.plan.name}`, state: `@${STATE_LABEL[ent.state]}` };
  if (ent.state === "trialing") add("subscription", "ok", msg("diag.subTrial", { count: ent.trialDaysLeft ?? 0 }));
  else if (ent.active) add("subscription", "ok", msg("diag.subOk", vars));
  else add("subscription", "bad", msg("diag.subOff", vars), msg("diag.subFix"));

  const [u] = await db.select({ n: usage.conversations }).from(usage).where(and(eq(usage.businessId, businessId), eq(usage.month, usageMonth(now))));
  const used = u?.n ?? 0, max = ent.plan.conversations;
  if (used >= max) add("quota", "bad", msg("diag.quotaOut", { used, max }), msg("diag.quotaFix"));
  else if (used >= max * 0.9) add("quota", "warn", msg("diag.quotaNear", { used, max }), msg("diag.quotaFix"));
  else add("quota", "ok", msg("diag.quotaOk", { used, max }));

  const waiting = await unanswered(businessId, now);
  if (waiting) add("waiting", "bad", msg("diag.waiting", { count: waiting }), msg("diag.waitingFix"));
  else add("waiting", "ok", msg("diag.waitingOk"));

  const handed = await one(db.select({ n: count() }).from(conversations)
    .where(and(eq(conversations.businessId, businessId), inArray(conversations.status, ["needs_human", "human"]))));
  if (handed) add("handoffs", "info", msg("diag.handoffs", { count: handed }));

  if (b.approvalMode) {
    const drafts = await one(db.select({ n: count() }).from(replyDrafts).where(eq(replyDrafts.businessId, businessId)));
    add("approval", drafts ? "warn" : "info", msg("diag.approvalOn", { count: drafts }), msg("diag.approvalFix"));
  }

  const [wa] = await db.select({ active: channels.active }).from(channels).where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp"))).limit(1);
  if (!wa?.active) add("whatsapp", "info", msg("diag.waNone"));
  else if (!ent.features.has("whatsapp")) add("whatsapp", "bad", msg("diag.waPlan"), msg("diag.quotaFix"));
  else add("whatsapp", "ok", msg("diag.waOk"));

  const failed = await db.select({ error: messages.deliveryError }).from(messages)
    .where(and(eq(messages.businessId, businessId), eq(messages.deliveryStatus, "failed"), gte(messages.createdAt, week)))
    .orderBy(desc(messages.createdAt));
  if (failed.length) add("delivery", "bad", msg("diag.delivery", { count: failed.length, error: (failed[0].error ?? "—").slice(0, 300) }), msg("diag.deliveryFix"));

  const nServices = await one(db.select({ n: count() }).from(services).where(and(eq(services.businessId, businessId), eq(services.active, true))));
  const nHours = await one(db.select({ n: count() }).from(businessHours).where(eq(businessHours.businessId, businessId)));
  const nKnowledge = await one(db.select({ n: count() }).from(knowledgeChunks).where(eq(knowledgeChunks.businessId, businessId)));
  if (!nServices) add("services", "bad", msg("diag.servicesNone"));
  if (!nHours && ent.features.has("booking")) add("hours", "warn", msg("diag.hoursNone"));
  if (!nKnowledge) add("knowledge", "warn", msg("diag.knowledgeNone"));
  else if (nKnowledge < 5) add("knowledge", "info", msg("diag.knowledgeFew", { count: nKnowledge }));
  if (nServices && nHours && nKnowledge >= 5) add("setup", "ok", msg("diag.setupOk"));

  if (!b.remindersEnabled) add("reminders", "info", msg("diag.remindersOff"));
  const failedReminders = await db.select({ note: reminders.note }).from(reminders)
    .where(and(eq(reminders.businessId, businessId), eq(reminders.status, "failed"), gte(reminders.sendAt, week), lt(reminders.sendAt, now)))
    .orderBy(desc(reminders.sendAt));
  if (failedReminders.length) {
    add("reminderFailures", "warn", msg("diag.reminders", { count: failedReminders.length, error: (failedReminders[0].note ?? "—").slice(0, 300) }));
  }

  const calendars = await one(db.select({ n: count() }).from(calendarConnections)
    .where(and(eq(calendarConnections.businessId, businessId), inArray(calendarConnections.status, ["error", "reconnect"]))));
  if (calendars) add("calendar", "warn", msg("diag.calendar", { count: calendars }), msg("diag.calendarFix"));

  const bad = await one(db.select({ n: count() }).from(messageFeedback)
    .where(and(eq(messageFeedback.businessId, businessId), eq(messageFeedback.rating, -1), gte(messageFeedback.createdAt, new Date(now.getTime() - 30 * DAY)))));
  if (bad) add("ratings", "warn", msg("diag.ratings", { count: bad }));

  const [owner] = await db.select({ name: users.name, email: users.email }).from(users)
    .where(and(eq(users.businessId, businessId), eq(users.role, "owner"))).limit(1);

  return { business: b, owner: owner ?? null, checks: checks.sort((x, y) => ORDER[x.level] - ORDER[y.level]) };
}

/** Problems that affect every business. */
export async function platformChecks(): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (id: string, level: Level, text: string) => checks.push({ id, level, text });
  const q = await queueHealth();
  if (!q.redis) add("redis", "bad", msg("diag.redisDown"));
  if (q.workerAgeMs === null || q.workerAgeMs >= WORKER_STALE_MS) add("worker", "bad", msg("diag.workerDown"));
  if (!process.env.ANTHROPIC_API_KEY?.trim()) add("apiKey", "bad", msg("diag.noApiKey"));
  if (!mailConfigured()) add("mail", "warn", msg("diag.noMail"));
  if (!checks.some((c) => c.level === "bad")) add("system", "ok", msg("diag.systemOk"));
  return checks;
}
