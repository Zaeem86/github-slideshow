import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export * from "./schema";
export { schema };

const globalForDb = globalThis as unknown as { __wakeelakPool?: Pool };

const MISSING_URL = "DATABASE_URL غير معرّف. انسخ .env.example إلى .env";

function makePool() {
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
  return new Pool({ connectionString: url, max: 10 });
}

// إعادة استخدام نفس الاتصال أثناء التطوير (Next.js يعيد تحميل الوحدات)
export const pool = globalForDb.__wakeelakPool ?? makePool();
if (process.env.NODE_ENV !== "production") globalForDb.__wakeelakPool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
