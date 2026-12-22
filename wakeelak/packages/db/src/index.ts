import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export * from "./schema";
export { schema };

const globalForDb = globalThis as unknown as { __wakeelakPool?: Pool };

function makePool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL غير معرّف. انسخ .env.example إلى .env");
  return new Pool({ connectionString: url, max: 10 });
}

// إعادة استخدام نفس الاتصال أثناء التطوير (Next.js يعيد تحميل الوحدات)
export const pool = globalForDb.__wakeelakPool ?? makePool();
if (process.env.NODE_ENV !== "production") globalForDb.__wakeelakPool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
