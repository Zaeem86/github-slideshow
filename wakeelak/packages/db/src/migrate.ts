import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { db, pool } from "./index";

const folder = fileURLToPath(new URL("../migrations", import.meta.url));
await migrate(db, { migrationsFolder: folder });
console.log("تم تطبيق الترحيلات");
await pool.end();
