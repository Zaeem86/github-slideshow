/**
 * فحص الصحة لمراقبة التشغيل: قاعدة البيانات وRedis ونبضة العامل الخلفي.
 * 200 إن كان كل شيء سليماً، و503 مع تفاصيل ما تعطل.
 */
import { pool } from "@wakeelak/db";
import { queueHealth } from "@wakeelak/queue";

export const dynamic = "force-dynamic";

/** العامل ينبض مع كل دورة تذكيرات (دقيقة افتراضياً)؛ نعدّه متوقفاً بعد 5 دقائق صمت. */
const WORKER_STALE_MS = 5 * 60_000;

export async function GET() {
  const started = Date.now();
  let database = false;
  try {
    await pool.query("select 1");
    database = true;
  } catch { /* يُبلَّغ في النتيجة */ }
  const q = await queueHealth();
  const worker = q.workerAgeMs !== null && q.workerAgeMs < WORKER_STALE_MS;
  const ok = database && q.redis && worker;
  return Response.json(
    { ok, database, redis: q.redis, worker, workerLastBeatSec: q.workerAgeMs === null ? null : Math.round(q.workerAgeMs / 1000), ms: Date.now() - started },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
