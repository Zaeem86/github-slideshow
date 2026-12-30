import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildSystemPrompt, entitlements, planState, toolsFor, type BusinessContext } from "@wakeelak/agent";
import { formEncode, mapStatus, planForPrice, verifyStripeSignature } from "@wakeelak/channels";

const NOW = new Date("2026-12-23T12:00:00Z");
const DAY = 86_400_000;
const b = (o: Partial<{ plan: string; subscriptionStatus: string; trialEndsAt: Date; currentPeriodEnd: Date | null }>) => ({
  plan: "trial", subscriptionStatus: "trialing", trialEndsAt: new Date(NOW.getTime() + 5 * DAY), currentPeriodEnd: null, ...o,
});

describe("حالة الاشتراك", () => {
  it("التجربة سارية ثم تنتهي", () => {
    expect(planState(b({}), NOW)).toBe("trialing");
    expect(entitlements(b({}), NOW).trialDaysLeft).toBe(5);
    expect(planState(b({ trialEndsAt: new Date(NOW.getTime() - 1) }), NOW)).toBe("trial_ended");
    expect(entitlements(b({ trialEndsAt: new Date(NOW.getTime() - 1) }), NOW).active).toBe(false);
  });
  it("فشل التجديد: مهلة 7 أيام ثم إيقاف", () => {
    const end = new Date(NOW.getTime() - 3 * DAY);
    expect(planState(b({ plan: "growth", subscriptionStatus: "past_due", currentPeriodEnd: end }), NOW)).toBe("past_due");
    expect(entitlements(b({ plan: "growth", subscriptionStatus: "past_due", currentPeriodEnd: end }), NOW).active).toBe(true);
    const old = new Date(NOW.getTime() - 8 * DAY);
    expect(planState(b({ plan: "growth", subscriptionStatus: "past_due", currentPeriodEnd: old }), NOW)).toBe("suspended");
  });
  it("الإلغاء يبقى فعّالاً حتى نهاية المدة المدفوعة", () => {
    expect(planState(b({ plan: "growth", subscriptionStatus: "canceled", currentPeriodEnd: new Date(NOW.getTime() + DAY) }), NOW)).toBe("active");
    expect(planState(b({ plan: "growth", subscriptionStatus: "canceled", currentPeriodEnd: new Date(NOW.getTime() - DAY) }), NOW)).toBe("canceled");
  });
  it("باقة البداية بلا واتساب ولا مواعيد ولا فواتير", () => {
    const e = entitlements(b({ plan: "starter", subscriptionStatus: "active" }), NOW);
    expect([...e.features]).toEqual([]);
    expect(e.plan.conversations).toBe(500);
    expect([...entitlements(b({ plan: "growth", subscriptionStatus: "active" }), NOW).features].sort()).toEqual(["booking", "email", "invoices", "whatsapp"]);
  });
  it("باقة غير معروفة لا تفتح مزايا", () => {
    expect(entitlements(b({ plan: "gold", subscriptionStatus: "active" }), NOW).plan.id).toBe("starter");
  });
});

describe("الوكيل حسب الباقة", () => {
  it("الأدوات المتاحة تتبع المزايا", () => {
    const names = toolsFor(new Set()).map((t) => t.name);
    expect(names).toEqual(["search_knowledge", "handoff_to_human"]);
    expect(toolsFor(new Set(["booking"])).map((t) => t.name)).toContain("book_appointment");
    expect(toolsFor(new Set(["booking"])).map((t) => t.name)).not.toContain("report_payment");
  });
  it("التعليمات بلا مواعيد تطلب التحويل بدل الحجز", () => {
    const ctx = { business: { name: "م", type: "صالون", timezone: "Asia/Riyadh", currency: "SAR", tone: "friendly", phone: null, agentInstructions: null }, services: [], hours: [] } as unknown as BusinessContext;
    const none = buildSystemPrompt(ctx, new Set());
    expect(none).not.toContain("check_availability");
    expect(none).not.toContain("report_payment");
    expect(none).toContain("Don't book appointments");
    expect(buildSystemPrompt(ctx)).toContain("check_availability");
  });
});

describe("Stripe", () => {
  it("ترميز النماذج المتداخلة", () => {
    expect(formEncode({ mode: "subscription", line_items: [{ price: "p_1", quantity: 1 }], metadata: { business_id: "x y" }, skip: undefined }))
      .toBe("mode=subscription&line_items%5B0%5D%5Bprice%5D=p_1&line_items%5B0%5D%5Bquantity%5D=1&metadata%5Bbusiness_id%5D=x%20y");
  });
  it("التحقق من التوقيع ورفض القديم والمزوّر", () => {
    const now = Date.now(); const t = Math.floor(now / 1000); const body = '{"a":1}';
    const sig = crypto.createHmac("sha256", "whsec").update(`${t}.${body}`).digest("hex");
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec", now)).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=bad,v1=${sig}`, "whsec", now)).toBe(true);
    expect(verifyStripeSignature('{"a":2}', `t=${t},v1=${sig}`, "whsec", now)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "other", now)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec", now + 600_000)).toBe(false);
    expect(verifyStripeSignature(body, null, "whsec", now)).toBe(false);
  });
  it("تحويل الحالات والأسعار", () => {
    expect(mapStatus("trialing")).toBe("active");
    expect(mapStatus("unpaid")).toBe("past_due");
    expect(mapStatus("incomplete_expired")).toBe("canceled");
    expect(mapStatus("incomplete")).toBeNull();
    process.env.STRIPE_PRICE_GROWTH = "price_g";
    expect(planForPrice("price_g")).toBe("growth");
    expect(planForPrice("price_x")).toBeNull();
  });
});
