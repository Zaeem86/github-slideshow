import { msg } from "@wakeelak/i18n";
/**
 * العامل الخلفي:
 * - inbound-messages: يشغّل الوكيل على رسائل العملاء ويحفظ ردوده.
 * - outbound-messages: يرسل ردود الوكيل والموظفين إلى واتساب.
 * - reminders: every minute, sends due reminders and review requests, the owners' morning summaries and any held handoff alerts,
 *   syncs connected Google and Outlook calendars, and reads the connected mailboxes.
 * التشغيل: npm run worker  (يحتاج DATABASE_URL وREDIS_URL وANTHROPIC_API_KEY، وENCRYPTION_KEY لواتساب)
 */
import Anthropic from "@anthropic-ai/sdk";
import { Queue, Worker } from "bullmq";
import { ConversationBusyError, noteDraft, noteHandoff, processConversation } from "@wakeelak/agent";
import { cleanNotifications, deliverMessage, deliverNotifications, graphSender, notifyDraftWaiting, notifyHandoffsFor, processCalendarSync, processEmailSync, processDailyBriefs, processDueReminders, processHandoffAlerts } from "@wakeelak/channels";
import { conversations, db, emailAccounts, handoffs, lockPool, pool } from "@wakeelak/db";
import {
  beatWorker, enqueueInbound, enqueueOutbound, INBOUND_QUEUE, OUTBOUND_QUEUE, redisConnection, REMINDERS_QUEUE, type InboundJob, type OutboundJob,
} from "@wakeelak/queue";
import { and, eq } from "drizzle-orm";

const client = new Anthropic();
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 5);

/** Sends what the assistant noted to the team's devices. Never fails the job that noted it. */
function pushNow(businessIds?: string[]) {
  return deliverNotifications(new Date(), undefined, businessIds).then(() => {}).catch((e) => console.error("[push]", e.message));
}

/** Emails the team if this conversation now needs a person. */
function alertTeam(conversationId: string) {
  return notifyHandoffsFor(conversationId).catch((e) => {
    console.error("[handoff-alert]", e.message);
    return { on: false, sent: 0 };
  });
}

async function isEmail(conversationId: string) {
  const [row] = await db.select({ id: emailAccounts.id }).from(conversations)
    .innerJoin(emailAccounts, eq(emailAccounts.channelId, conversations.channelId))
    .where(eq(conversations.id, conversationId)).limit(1);
  return !!row;
}

async function emailNoticeOn(conversationId: string) {
  const [row] = await db.select({ notify: emailAccounts.notify }).from(conversations)
    .innerJoin(emailAccounts, eq(emailAccounts.channelId, conversations.channelId))
    .where(eq(conversations.id, conversationId)).limit(1);
  return !!row && row.notify !== "off";
}

const inbound = new Worker<InboundJob>(INBOUND_QUEUE, async (job) => {
  const started = Date.now();
  const res = await processConversation(client, job.data.conversationId);
  console.log(`[inbound] ${job.data.conversationId} ${res.status}${"reason" in res ? `:${res.reason}` : ""}${"handoff" in res && res.handoff ? " (handoff)" : ""} ${Date.now() - started}ms`);
  if (res.status === "replied") await enqueueOutbound(res.messageId);
  // the reply is saved: a failing mail server must not run the agent again
  const alert = await alertTeam(job.data.conversationId);
  // a draft that also needs a person gets one email, not two
  // nor does a drafted reply to an email whose arrival the owner is told about anyway
  if (res.status === "drafted" && !(res.handoff && alert.on) && !(await emailNoticeOn(job.data.conversationId))) await notifyDraftWaiting(res.businessId).catch((e) => console.error("[draft-notice]", e.message));
  // on the team's devices too, unless it was the handoff above
  await noteHandoff(job.data.conversationId).then(async (handoff) => {
    // a reply to an email is not news by itself: its arrival already was
    if (!handoff && res.status === "drafted" && !(await isEmail(job.data.conversationId))) await noteDraft(res.businessId, job.data.conversationId);
  }).catch((e) => console.error("[notify]", e.message));
  await pushNow();
  return res;
}, { connection: redisConnection(), concurrency });

inbound.on("failed", async (job, err) => {
  if (!job) return;
  if (err instanceof ConversationBusyError) return; // ستُعاد المحاولة
  console.error(`[inbound] ${job.data.conversationId} attempt ${job.attemptsMade}/${job.opts.attempts}:`, err.message);
  // بعد آخر محاولة: لا نترك العميل بلا رد ولا نترك المحادثة معلّقة
  if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
    const id = job.data.conversationId;
    const [conv] = await db.update(conversations).set({ status: "needs_human" })
      .where(and(eq(conversations.id, id), eq(conversations.status, "bot"))).returning();
    if (conv) {
      await db.insert(handoffs).values({ businessId: conv.businessId, conversationId: id, reason: "unknown", summary: msg("agent.workerFailed") });
      await alertTeam(id);
      await noteHandoff(id).then(() => pushNow()).catch((e) => console.error("[notify]", e.message));
    }
  }
});

const outbound = new Worker<OutboundJob>(OUTBOUND_QUEUE, async (job) => {
  const res = await deliverMessage(job.data.messageId, graphSender);
  if (res !== "noop") console.log(`[outbound] ${job.data.messageId} ${res}`);
  return res;
}, { connection: redisConnection(), concurrency });
outbound.on("failed", (job, err) => console.error(`[outbound] ${job?.data.messageId} attempt ${job?.attemptsMade}:`, err.message));

const remindersQueue = new Queue(REMINDERS_QUEUE, { connection: redisConnection() });
await remindersQueue.upsertJobScheduler("tick", { every: Number(process.env.REMINDER_INTERVAL_MS ?? 60_000) }, { name: "tick" });
const heartbeat = redisConnection();
await beatWorker(heartbeat);
// Morning summaries run beside the reminders, so a slow mail server never delays them
let briefs: Promise<void> | null = null;
function runBriefs() {
  briefs ??= processDailyBriefs()
    .then((b) => { if (b.sent || b.failed) console.log(`[brief] sent ${b.sent}, failed ${b.failed}`); })
    .catch((e) => console.error("[brief]", e.message))
    .finally(() => { briefs = null; });
}
// Calendars sync beside the reminders too: Google or Microsoft being slow never delays them
let calendars: Promise<void> | null = null;
function runCalendars() {
  calendars ??= processCalendarSync()
    .then((r) => { if (r.reconnect || r.failed) console.log(`[calendar] synced ${r.ok}, failed ${r.failed}, to reconnect ${r.reconnect}`); })
    .catch((e) => console.error("[calendar]", e.message))
    .finally(() => { calendars = null; });
}
// Mailboxes beside the reminders as well
let mailboxes: Promise<void> | null = null;
function runMailboxes() {
  mailboxes ??= processEmailSync(client, (id) => enqueueInbound(id))
    .then((r) => { if (r.reconnect || r.failed) console.log(`[email] synced ${r.ok}, failed ${r.failed}, to reconnect ${r.reconnect}`); })
    .catch((e) => console.error("[email]", e.message))
    .finally(() => { mailboxes = null; });
}
// Alerts held back by the five-minute limit
let alerts: Promise<void> | null = null;
function runAlerts() {
  alerts ??= processHandoffAlerts()
    .then((r) => { if (r.sent || r.failed) console.log(`[handoff-alert] sent ${r.sent}, failed ${r.failed}`); })
    .catch((e) => console.error("[handoff-alert]", e.message))
    .finally(() => { alerts = null; });
}
// What is left to push: new mail, and anything noted while the worker was busy
let pushes: Promise<void> | null = null;
function runPushes() {
  pushes ??= cleanNotifications().then(() => pushNow()).catch((e) => console.error("[push]", e.message))
    .finally(() => { pushes = null; });
}
const reminderWorker = new Worker(REMINDERS_QUEUE, async () => {
  await beatWorker(heartbeat);
  runBriefs();
  runAlerts();
  runCalendars();
  runMailboxes();
  runPushes();
  const run = await processDueReminders(graphSender);
  if (run.sent || run.failed || run.cancelled) console.log(`[reminders] sent ${run.sent}, failed ${run.failed}, cancelled ${run.cancelled}`);
  return run;
}, { connection: redisConnection(), concurrency: 1 });
reminderWorker.on("failed", (_job, err) => console.error("[reminders]", err.message));
console.log(`[worker] listening on "${INBOUND_QUEUE}", "${OUTBOUND_QUEUE}", "${REMINDERS_QUEUE}"`);


async function shutdown() {
  await Promise.all([inbound.close(), outbound.close(), reminderWorker.close(), remindersQueue.close()]);
  await Promise.all([briefs, calendars, alerts, mailboxes, pushes]);
  heartbeat.disconnect();
  await Promise.all([pool.end(), lockPool.end()]);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
