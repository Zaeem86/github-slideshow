/**
 * العامل الخلفي: يستهلك طابور الرسائل الواردة ويشغّل وكيل الردود.
 * التشغيل: npm run worker  (يحتاج DATABASE_URL وREDIS_URL وANTHROPIC_API_KEY)
 */
import Anthropic from "@anthropic-ai/sdk";
import { Worker } from "bullmq";
import { ConversationBusyError, processConversation } from "@wakeelak/agent";
import { conversations, db, handoffs, pool } from "@wakeelak/db";
import { INBOUND_QUEUE, redisConnection, type InboundJob } from "@wakeelak/queue";
import { and, eq } from "drizzle-orm";

const client = new Anthropic();

const worker = new Worker<InboundJob>(INBOUND_QUEUE, async (job) => {
  const started = Date.now();
  const res = await processConversation(client, job.data.conversationId);
  console.log(`[inbound] ${job.data.conversationId} ${res.status}${"reason" in res ? `:${res.reason}` : ""}${"handoff" in res && res.handoff ? " (handoff)" : ""} ${Date.now() - started}ms`);
  return res;
}, { connection: redisConnection(), concurrency: Number(process.env.WORKER_CONCURRENCY ?? 5) });

worker.on("failed", async (job, err) => {
  if (!job) return;
  if (err instanceof ConversationBusyError) return; // ستُعاد المحاولة
  console.error(`[inbound] ${job.data.conversationId} attempt ${job.attemptsMade}/${job.opts.attempts}:`, err.message);
  // بعد آخر محاولة: لا نترك العميل بلا رد ولا نترك المحادثة معلّقة
  if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
    const id = job.data.conversationId;
    const [conv] = await db.update(conversations).set({ status: "needs_human" })
      .where(and(eq(conversations.id, id), eq(conversations.status, "bot"))).returning();
    if (conv) await db.insert(handoffs).values({ businessId: conv.businessId, conversationId: id, reason: "unknown", summary: "تعذّر على الوكيل الرد آلياً (خطأ تقني)" });
  }
});

worker.on("ready", () => console.log(`[worker] listening on "${INBOUND_QUEUE}"`));

async function shutdown() {
  await worker.close();
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
