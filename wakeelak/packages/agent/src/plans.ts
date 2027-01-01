import { and, count, eq, gt, isNull } from "drizzle-orm";
import { businesses, db, invitations, usage, users, type Business } from "@wakeelak/db";
import { msg, type MessageKey } from "@wakeelak/i18n";

export type PlanId = "trial" | "starter" | "growth" | "business";
export type Feature = "whatsapp" | "booking" | "invoices" | "email";

export type Plan = {
  id: PlanId;
  /** Message key for the plan name */
  name: MessageKey;
  /** Monthly price in the billing currency, for display (Stripe holds the real price). */
  /** Monthly price in the billing currency (BILLING_CURRENCY, default EUR) */
  price: number;
  conversations: number;
  members: number;
  features: readonly Feature[];
  blurb: MessageKey;
};

/** الباقات كما في المخطط. التجربة تفتح كل شيء بحد محادثات أقل حتى يجرّب المحل المنتج كاملاً. */
export const PLANS: Record<PlanId, Plan> = {
  trial: { id: "trial", name: "plan.trial", price: 0, conversations: 200, members: 5, features: ["whatsapp", "booking", "invoices", "email"], blurb: "plan.trialBlurb" },
  starter: { id: "starter", name: "plan.starter", price: 29, conversations: 500, members: 2, features: [], blurb: "plan.starterBlurb" },
  growth: { id: "growth", name: "plan.growth", price: 79, conversations: 2000, members: 5, features: ["whatsapp", "booking", "invoices", "email"], blurb: "plan.growthBlurb" },
  business: { id: "business", name: "plan.business", price: 149, conversations: 6000, members: 15, features: ["whatsapp", "booking", "invoices", "email"], blurb: "plan.businessBlurb" },
};
export const PAID_PLANS: PlanId[] = ["starter", "growth", "business"];

export const FEATURE_LABELS: Record<Feature, MessageKey> = { whatsapp: "feature.whatsapp", booking: "feature.booking", invoices: "feature.invoices", email: "feature.email" };

/** Currency the plan prices are charged in (must match the Stripe prices). */
export const billingCurrency = () => process.env.BILLING_CURRENCY ?? "EUR";

/** مهلة بعد فشل التجديد قبل إيقاف الوكيل، حتى يحدّث المحل بطاقته دون انقطاع. */
export const PAST_DUE_GRACE_DAYS = 7;

export type PlanState =
  | "trialing"      // تجربة سارية
  | "trial_ended"   // انتهت التجربة دون اشتراك
  | "active"
  | "past_due"      // فشل التجديد، ضمن المهلة
  | "suspended"     // فشل التجديد وانتهت المهلة
  | "canceled";     // أُلغي الاشتراك وانتهت مدته

export type Entitlements = {
  plan: Plan;
  state: PlanState;
  /** هل يعمل الوكيل والتذكيرات؟ */
  active: boolean;
  features: ReadonlySet<Feature>;
  /** أيام متبقية في التجربة (للتجربة فقط). */
  trialDaysLeft: number | null;
};

type BillingFields = Pick<Business, "plan" | "subscriptionStatus" | "trialEndsAt" | "currentPeriodEnd">;

const DAY = 86_400_000;

export function planState(b: BillingFields, now = new Date()): PlanState {
  const t = now.getTime();
  if (b.plan === "trial" || b.subscriptionStatus === "trialing") {
    return b.trialEndsAt.getTime() > t ? "trialing" : "trial_ended";
  }
  const periodEnd = b.currentPeriodEnd?.getTime() ?? null;
  switch (b.subscriptionStatus) {
    case "active":
      return "active";
    case "past_due":
      return periodEnd !== null && periodEnd + PAST_DUE_GRACE_DAYS * DAY < t ? "suspended" : "past_due";
    case "canceled":
      // يبقى الاشتراك صالحاً حتى نهاية المدة المدفوعة
      return periodEnd !== null && periodEnd > t ? "active" : "canceled";
    default:
      return "suspended";
  }
}

export function entitlements(b: BillingFields, now = new Date()): Entitlements {
  const plan = PLANS[(b.plan in PLANS ? b.plan : "starter") as PlanId];
  const state = planState(b, now);
  const active = state === "trialing" || state === "active" || state === "past_due";
  return {
    plan,
    state,
    active,
    features: new Set(active ? plan.features : []),
    trialDaysLeft: state === "trialing" ? Math.max(0, Math.ceil((b.trialEndsAt.getTime() - now.getTime()) / DAY)) : null,
  };
}

export function hasFeature(b: BillingFields, f: Feature, now = new Date()) {
  return entitlements(b, now).features.has(f);
}

/** الشهر الحالي بصيغة YYYY-MM (UTC، مثل عدّاد الاستهلاك). */
export function usageMonth(now = new Date()) {
  return now.toISOString().slice(0, 7);
}

export async function monthUsage(businessId: string, now = new Date()) {
  const [row] = await db.select({ conversations: usage.conversations, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens })
    .from(usage).where(and(eq(usage.businessId, businessId), eq(usage.month, usageMonth(now)))).limit(1);
  return row ?? { conversations: 0, inputTokens: 0, outputTokens: 0 };
}

/** Team members plus open (unaccepted, unexpired) invitations: an invitation holds a place until it is accepted. */
export async function memberCount(businessId: string, opts: { includeInvites?: boolean } = {}) {
  const [row] = await db.select({ n: count() }).from(users).where(eq(users.businessId, businessId));
  let n = row?.n ?? 0;
  if (opts.includeInvites !== false) {
    const [inv] = await db.select({ n: count() }).from(invitations)
      .where(and(eq(invitations.businessId, businessId), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())));
    n += inv?.n ?? 0;
  }
  return n;
}

export class PlanLimitError extends Error {
  constructor(message: string) { super(message); }
}

/** Thrown when adding a member beyond the plan limit. The message is a message key (msg()). */
export async function assertCanAddMember(b: BillingFields & { id: string }) {
  const ent = entitlements(b);
  if ((await memberCount(b.id)) >= ent.plan.members) {
    throw new PlanLimitError(msg("plan.memberLimit", { plan: `@${ent.plan.name}`, count: ent.plan.members }));
  }
}

/** Message key (msg()) explaining why a feature is unavailable. */
export function featureError(f: Feature, b: BillingFields) {
  const ent = entitlements(b);
  if (!ent.active) return msg("plan.inactive");
  return msg("plan.featureMissing", { feature: `@${FEATURE_LABELS[f]}`, plan: `@${ent.plan.name}` });
}

/** هل بقي للمحل محادثات جديدة هذا الشهر؟ */
export async function canStartConversation(b: BillingFields & { id: string }, now = new Date()) {
  const ent = entitlements(b, now);
  if (!ent.active) return { ok: false as const, why: "inactive" as const, ent };
  const u = await monthUsage(b.id, now);
  if (u.conversations >= ent.plan.conversations) return { ok: false as const, why: "limit" as const, ent };
  return { ok: true as const, ent };
}

/** تحديث حالة الاشتراك من Stripe أو من مشرف المنصة. */
export async function setSubscription(businessId: string, s: {
  plan?: PlanId; status: "trialing" | "active" | "past_due" | "canceled";
  currentPeriodEnd?: Date | null; trialEndsAt?: Date;
  stripeCustomerId?: string | null; stripeSubscriptionId?: string | null;
}) {
  await db.update(businesses).set({
    ...(s.plan ? { plan: s.plan } : {}),
    subscriptionStatus: s.status,
    ...(s.currentPeriodEnd !== undefined ? { currentPeriodEnd: s.currentPeriodEnd } : {}),
    ...(s.trialEndsAt ? { trialEndsAt: s.trialEndsAt } : {}),
    ...(s.stripeCustomerId !== undefined ? { stripeCustomerId: s.stripeCustomerId } : {}),
    ...(s.stripeSubscriptionId !== undefined ? { stripeSubscriptionId: s.stripeSubscriptionId } : {}),
  }).where(eq(businesses.id, businessId));
}
