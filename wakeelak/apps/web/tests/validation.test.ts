import { msg, translateMsg, translator } from "@wakeelak/i18n";
import { describe, expect, it } from "vitest";
import { parseForm, serviceSchema, signupSchema } from "@/lib/validation";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe("التحقق من النماذج", () => {
  it("يوحّد البريد إلى أحرف صغيرة", () => {
    const r = parseForm(signupSchema, fd({ businessName: "صالون لمسة", businessType: "صالون", ownerName: "منى", email: "  Mona@Example.COM ", password: "12345678", timezone: "Asia/Riyadh", acceptTerms: "yes" }));
    expect("data" in r && r.data.email).toBe("mona@example.com");
  });

  it("requires accepting the terms at sign-up", () => {
    const base = { businessName: "Kampaamo", businessType: "Kampaamo", ownerName: "Mona", email: "a@b.co", password: "12345678", timezone: "Europe/Helsinki" };
    expect(parseForm(signupSchema, fd(base), translator("fi"))).toEqual({ error: "Hyväksy käyttöehdot luodaksesi tilin" });
    expect(parseForm(signupSchema, fd({ ...base, acceptTerms: "no" }))).toEqual({ error: "legal.mustAccept" });
    expect("data" in parseForm(signupSchema, fd({ ...base, acceptTerms: "yes" }))).toBe(true);
  });

  it("يعيد رسالة كلمة مرور قصيرة بلغة المستخدم", () => {
    const f = fd({ businessName: "Kampaamo", businessType: "Kampaamo", ownerName: "Mona", email: "a@b.co", password: "123", timezone: "Europe/Helsinki" });
    expect(parseForm(signupSchema, f)).toEqual({ error: "v.passwordShort" });
    expect(parseForm(signupSchema, f, translator("ar"))).toEqual({ error: "كلمة المرور 8 أحرف على الأقل" });
    expect(parseForm(signupSchema, f, translator("en"))).toEqual({ error: translator("en")("v.passwordShort") });
  });

  it("يرفض منطقة زمنية خارج القائمة", () => {
    const r = parseForm(signupSchema, fd({ businessName: "صالون", businessType: "صالون", ownerName: "منى", email: "a@b.co", password: "12345678", timezone: "Mars/Base" }));
    expect("error" in r).toBe(true);
  });

  it("يرفض مدة خدمة أقل من 5 دقائق", () => {
    expect("error" in parseForm(serviceSchema, fd({ name: "قص", price: "60", durationMin: "2" }))).toBe(true);
  });
});

import { manualBookingSchema, parseHoursForm } from "@/lib/validation";

describe("الحجز اليدوي وساعات العمل", () => {
  const base = { customerName: "سارة", serviceId: "00000000-0000-4000-8000-000000000000", date: "2026-12-23", time: "17:00" };
  it("الجوال بالصيغة الدولية فقط", () => {
    expect(manualBookingSchema.parse({ ...base, phone: "+966 50 123 4567" }).phone).toBe("+966501234567");
    expect(manualBookingSchema.parse({ ...base, phone: "00966501234567" }).phone).toBe("+966501234567");
    expect(manualBookingSchema.parse({ ...base, phone: "" }).phone).toBeNull();
    expect(manualBookingSchema.safeParse({ ...base, phone: "0501234567" }).success).toBe(false);
  });
  it("«أي موظف» يعني null", () => {
    expect(manualBookingSchema.parse({ ...base, staffId: "any" }).staffId).toBeNull();
  });
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
  it("ساعات العمل: فترتان، أيام مغلقة، وأخطاء واضحة", () => {
    expect(parseHoursForm(form({ d0_open: "on", d0_o1: "09:00", d0_c1: "12:00", d0_o2: "16:00", d0_c2: "22:00", d1_o1: "09:00", d1_c1: "12:00" })))
      .toEqual({ rows: [{ weekday: 0, opens: "09:00", closes: "12:00" }, { weekday: 0, opens: "16:00", closes: "22:00" }] });
    expect(parseHoursForm(form({ d2_open: "on", d2_o1: "18:00", d2_c1: "00:00" }))).toEqual({ rows: [{ weekday: 2, opens: "18:00", closes: "00:00" }] });
    expect(parseHoursForm(form({ d3_open: "on", d3_o1: "10:00", d3_c1: "10:00" }))).toEqual({ error: msg("v.hoursEqual", { day: "@day.3" }) });
    expect(translateMsg(translator("ar"), msg("v.hoursEqual", { day: "@day.3" }))).toBe("وقت الفتح والإغلاق متساويان يوم الأربعاء");
    expect(parseHoursForm(form({ d4_open: "on", d4_o1: "09:00", d4_c1: "14:00", d4_o2: "13:00", d4_c2: "18:00" }))).toEqual({ error: msg("v.hoursOverlap", { day: "@day.4" }) });
    expect(translateMsg(translator("ar"), msg("v.hoursOverlap", { day: "@day.4" }))).toBe("الفترتان متداخلتان يوم الخميس");
  });
});
