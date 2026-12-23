import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const INBOUND_QUEUE = "inbound-messages";
export type InboundJob = { conversationId: string };

/**
 * اتصال Redis جديد. BullMQ 6 يحتاج نسخة جاهزة من ioredis في بيئة ESM،
 * وmaxRetriesPerRequest: null مطلوب للعمّال.
 */
export function redisConnection() {
  return new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
}

const g = globalThis as unknown as { __wkInbound?: Queue<InboundJob> };

function inboundQueue() {
  return (g.__wkInbound ??= new Queue<InboundJob>(INBOUND_QUEUE, { connection: redisConnection() }));
}

/**
 * يضع رسالة العميل في الطابور ليرد عليها الوكيل.
 * التأخير القصير يجمع الرسائل المتتالية السريعة؛ ومعرّف إزالة التكرار يمنع وجود أكثر من مهمة
 * منتظرة لنفس المحادثة (العامل يرد على آخر رسالة على أي حال).
 */
export async function enqueueInbound(conversationId: string) {
  await inboundQueue().add("reply", { conversationId }, {
    delay: 1200,
    deduplication: { id: conversationId, ttl: 1200 },
    attempts: 5,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

/* الرسائل الصادرة: رد الوكيل أو الموظف يُرسل لقناة العميل (واتساب) */
export const OUTBOUND_QUEUE = "outbound-messages";
export type OutboundJob = { messageId: string };

const go = globalThis as unknown as { __wkOutbound?: Queue<OutboundJob> };
function outboundQueue() {
  return (go.__wkOutbound ??= new Queue<OutboundJob>(OUTBOUND_QUEUE, { connection: redisConnection() }));
}

export async function enqueueOutbound(messageId: string) {
  await outboundQueue().add("send", { messageId }, {
    jobId: `out-${messageId}`, // نفس الرسالة لا تُرسل مرتين
    attempts: 6,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

/* التذكيرات: مهمة متكررة كل دقيقة */
export const REMINDERS_QUEUE = "reminders";

/** نبضة العامل الخلفي: يكتبها كل دورة تذكيرات، ويقرؤها فحص الصحة. */
export const WORKER_HEARTBEAT_KEY = "wk:worker:heartbeat";

const gh = globalThis as unknown as { __wkRedis?: Redis };
function sharedRedis() {
  if (!gh.__wkRedis) {
    gh.__wkRedis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 1, connectTimeout: 3000 });
    gh.__wkRedis.on("error", () => { /* يظهر في نتيجة فحص الصحة */ });
  }
  return gh.__wkRedis;
}

export async function beatWorker(conn: Redis) {
  await conn.set(WORKER_HEARTBEAT_KEY, String(Date.now()), "EX", 3600);
}

/** حالة Redis وآخر نبضة للعامل (بالمللي ثانية منذ آخر نبضة، أو null). */
export async function queueHealth(): Promise<{ redis: boolean; workerAgeMs: number | null }> {
  try {
    const r = sharedRedis();
    const [pong, beat] = await Promise.all([r.ping(), r.get(WORKER_HEARTBEAT_KEY)]);
    return { redis: pong === "PONG", workerAgeMs: beat ? Date.now() - Number(beat) : null };
  } catch {
    return { redis: false, workerAgeMs: null };
  }
}
