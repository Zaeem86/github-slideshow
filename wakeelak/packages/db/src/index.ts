import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export * from "./schema";
export { schema };

const globalForDb = globalThis as unknown as { __wakeelakPool?: Pool; __wakeelakLockPool?: Pool };

const MISSING_URL = "DATABASE_URL is not set. Copy .env.example to .env";

function makePool(max: number, waitMs: number) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    // بلا رابط: نسمح ببناء التطبيق (next build في Docker لا يملك قاعدة بيانات)،
    // وأول استعلام فعلي يفشل بهذه الرسالة الواضحة بدل الاتصال بقاعدة افتراضية.
    const p = new Pool({ max: 1 });
    const fail = () => Promise.reject(new Error(MISSING_URL));
    p.connect = fail as unknown as Pool["connect"];
    p.query = fail as unknown as Pool["query"];
    return p;
  }
  // waiting for a free connection ends in an error (the job is retried), never in silence
  return new Pool({ connectionString: url, max, connectionTimeoutMillis: waitMs });
}

// إعادة استخدام نفس الاتصال أثناء التطوير (Next.js يعيد تحميل الوحدات)
export const pool = globalForDb.__wakeelakPool ?? makePool(10, 30_000);
if (process.env.NODE_ENV !== "production") globalForDb.__wakeelakPool = pool;

/**
 * Connections that only hold an advisory lock while slow work runs (a reply, a calendar sync).
 * Kept apart from `pool`: taken from there, they left that work none for its own queries, and it all stopped.
 * One per reply the worker runs at once, and a few to spare.
 */
const lockMax = Math.min(Math.max(Number(process.env.WORKER_CONCURRENCY) || 5, 5) + 5, 50);
export const lockPool = globalForDb.__wakeelakLockPool ?? makePool(lockMax, 120_000);
if (process.env.NODE_ENV !== "production") globalForDb.__wakeelakLockPool = lockPool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
