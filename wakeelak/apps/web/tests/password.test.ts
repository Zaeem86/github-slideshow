import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@wakeelak/db/password";

describe("تشفير كلمات المرور", () => {
  it("يقبل الكلمة الصحيحة ويرفض الخاطئة", async () => {
    const h = await hashPassword("كلمة-سر-قوية-123");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("كلمة-سر-قوية-123", h)).toBe(true);
    expect(await verifyPassword("كلمة-سر-خاطئة", h)).toBe(false);
  });

  it("كل تشفير له ملح مختلف", async () => {
    expect(await hashPassword("abcdefgh")).not.toBe(await hashPassword("abcdefgh"));
  });

  it("يرفض صيغة تالفة بدل أن ينهار", async () => {
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  });
});
