import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// اختبارات التكامل تعمل فقط إذا عُرّف TEST_DATABASE_URL (قاعدة بيانات فارغة مخصصة للاختبار)
const testDb = process.env.TEST_DATABASE_URL;

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    // بدون قاعدة اختبار: رابط وهمي حتى تُحمَّل الوحدات؛ اختبارات الوحدة لا تتصل بقاعدة البيانات
    env: { DATABASE_URL: testDb ?? "postgres://no-db@127.0.0.1:1/unit-tests-only" },
    fileParallelism: false,
  },
});
