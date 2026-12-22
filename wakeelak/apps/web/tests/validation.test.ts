import { describe, expect, it } from "vitest";
import { parseForm, serviceSchema, signupSchema } from "@/lib/validation";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe("التحقق من النماذج", () => {
  it("يوحّد البريد إلى أحرف صغيرة", () => {
    const r = parseForm(signupSchema, fd({ businessName: "صالون لمسة", businessType: "صالون", ownerName: "منى", email: "  Mona@Example.COM ", password: "12345678", timezone: "Asia/Riyadh" }));
    expect("data" in r && r.data.email).toBe("mona@example.com");
  });

  it("يعيد رسالة عربية لكلمة مرور قصيرة", () => {
    const r = parseForm(signupSchema, fd({ businessName: "صالون", businessType: "صالون", ownerName: "منى", email: "a@b.co", password: "123", timezone: "Asia/Riyadh" }));
    expect(r).toEqual({ error: "كلمة المرور 8 أحرف على الأقل" });
  });

  it("يرفض منطقة زمنية خارج القائمة", () => {
    const r = parseForm(signupSchema, fd({ businessName: "صالون", businessType: "صالون", ownerName: "منى", email: "a@b.co", password: "12345678", timezone: "Mars/Base" }));
    expect("error" in r).toBe(true);
  });

  it("يرفض مدة خدمة أقل من 5 دقائق", () => {
    expect("error" in parseForm(serviceSchema, fd({ name: "قص", price: "60", durationMin: "2" }))).toBe(true);
  });
});
