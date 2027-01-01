/**
 * اشتراكات المنصة عبر Stripe (Checkout + Customer Portal + Webhooks)، بطلبات REST مباشرة.
 * هذا دفع المحل للمنصة، لا دفع عملاء المحل (ذلك عبر روابط الدفع في الفواتير).
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { PAID_PLANS, setSubscription, type PlanId } from "@wakeelak/agent";
import { businesses, db } from "@wakeelak/db";

export class StripeError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export function stripeConfigured() {
  return !!process.env.STRIPE_SECRET_KEY && PAID_PLANS.every((p) => !!priceFor(p));
}

export function priceFor(plan: PlanId): string | undefined {
  return process.env[`STRIPE_PRICE_${plan.toUpperCase()}`];
}

export function planForPrice(priceId: string | undefined | null): PlanId | null {
  if (!priceId) return null;
  return PAID_PLANS.find((p) => priceFor(p) === priceId) ?? null;
}

/** يحوّل كائناً متداخلاً إلى صيغة Stripe: a[b][0][c]=v */
export function formEncode(obj: Record<string, unknown>, prefix = ""): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") {
      const nested = Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [String(i), x])) : (v as Record<string, unknown>);
      const s = formEncode(nested, key);
      if (s) parts.push(s);
    } else {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts.join("&");
}

async function stripe<T>(method: "GET" | "POST" | "DELETE", path: string, body?: Record<string, unknown>): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new StripeError("STRIPE_SECRET_KEY is not set");
  const base = process.env.STRIPE_API_URL ?? "https://api.stripe.com";
  const res = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded", "stripe-version": "2025-03-31.basil" },
    body: body ? formEncode(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) throw new StripeError(json.error?.message ?? `Stripe ${res.status}`, res.status);
  return json;
}

/** Creates a checkout session for a new subscription and returns its URL. The page opens in the user's language. */
export async function createCheckout(opts: {
  business: { id: string; name: string; stripeCustomerId: string | null };
  email: string; plan: PlanId; appUrl: string; locale?: string;
}): Promise<string> {
  const price = priceFor(opts.plan);
  if (!price) throw new StripeError(`No Stripe price for plan ${opts.plan}`);
  let customer = opts.business.stripeCustomerId;
  if (!customer) {
    const c = await stripe<{ id: string }>("POST", "customers", { name: opts.business.name, email: opts.email, metadata: { business_id: opts.business.id } });
    customer = c.id;
    await db.update(businesses).set({ stripeCustomerId: customer }).where(eq(businesses.id, opts.business.id));
  }
  const s = await stripe<{ url: string }>("POST", "checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: opts.business.id,
    line_items: [{ price, quantity: 1 }],
    success_url: `${opts.appUrl}/dashboard/billing?done=1`,
    cancel_url: `${opts.appUrl}/dashboard/billing`,
    subscription_data: { metadata: { business_id: opts.business.id } },
    metadata: { business_id: opts.business.id },
    allow_promotion_codes: "true",
    locale: opts.locale ?? "auto",
  });
  return s.url;
}

/** Stripe portal to change plan or card, or cancel. */
export async function createPortal(customerId: string, appUrl: string, locale?: string): Promise<string> {
  const s = await stripe<{ url: string }>("POST", "billing_portal/sessions", { customer: customerId, return_url: `${appUrl}/dashboard/billing`, locale: locale ?? "auto" });
  return s.url;
}

export async function cancelSubscriptionNow(subscriptionId: string) {
  await stripe("DELETE", `subscriptions/${subscriptionId}`);
}

/** يتحقق من توقيع Stripe-Signature (t=…,v1=…) خلال 5 دقائق. */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

type StripeSubscription = {
  id: string; customer: string; status: string; metadata?: Record<string, string>;
  current_period_end?: number;
  items?: { data?: { price?: { id?: string }; current_period_end?: number }[] };
};

/** يحوّل حالة Stripe إلى حالتنا. */
export function mapStatus(s: string): "active" | "past_due" | "canceled" | null {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid") return "past_due";
  if (s === "canceled" || s === "incomplete_expired") return "canceled";
  return null; // incomplete: ننتظر نتيجة الدفع
}

async function businessFor(sub: { metadata?: Record<string, string>; customer: string }) {
  const id = sub.metadata?.business_id;
  if (id) {
    const [b] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, id)).limit(1);
    if (b) return b.id;
  }
  const [b] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.stripeCustomerId, sub.customer)).limit(1);
  return b?.id ?? null;
}

export type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };

/** يطبّق حدث Stripe على اشتراك المحل. آمن للتكرار: كل حدث يضبط الحالة كاملة. */
export async function applyStripeEvent(ev: StripeEvent): Promise<string> {
  if (ev.type === "checkout.session.completed") {
    const s = ev.data.object as { client_reference_id?: string; customer?: string; subscription?: string; metadata?: Record<string, string> };
    const id = s.client_reference_id ?? s.metadata?.business_id;
    if (!id || !s.customer) return "ignored";
    await db.update(businesses).set({ stripeCustomerId: s.customer, ...(s.subscription ? { stripeSubscriptionId: s.subscription } : {}) }).where(eq(businesses.id, id));
    return "linked";
  }
  if (ev.type.startsWith("customer.subscription.")) {
    const sub = ev.data.object as unknown as StripeSubscription;
    const businessId = await businessFor(sub);
    if (!businessId) return "unknown_business";
    const item = sub.items?.data?.[0];
    const periodEnd = item?.current_period_end ?? sub.current_period_end;
    const status = ev.type === "customer.subscription.deleted" ? "canceled" : mapStatus(sub.status);
    if (!status) return "pending";
    const plan = planForPrice(item?.price?.id);
    await setSubscription(businessId, {
      ...(plan ? { plan } : {}),
      status,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      stripeCustomerId: sub.customer,
      stripeSubscriptionId: sub.id,
    });
    return status;
  }
  return "ignored";
}
