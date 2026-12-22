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
