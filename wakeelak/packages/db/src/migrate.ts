import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { db, pool } from "./index";

const folder = fileURLToPath(new URL("../migrations", import.meta.url));
await migrate(db, { migrationsFolder: folder });
console.log("Migrations applied");
await pool.end();
