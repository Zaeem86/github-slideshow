import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// اختبارات التكامل تعمل فقط إذا عُرّف TEST_DATABASE_URL (قاعدة بيانات فارغة مخصصة للاختبار)
const testDb = process.env.TEST_DATABASE_URL;

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    env: testDb ? { DATABASE_URL: testDb } : {},
    fileParallelism: false,
  },
});
