import type { NextConfig } from "next";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// نقرأ ملف .env من جذر المشروع حتى يشترك فيه التطبيق وحزمة قاعدة البيانات
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  transpilePackages: ["@wakeelak/db", "@wakeelak/agent", "@wakeelak/queue", "@wakeelak/channels"],
  serverExternalPackages: ["pg", "bullmq"],
};

export default config;
