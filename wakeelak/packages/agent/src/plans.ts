import { and, count, eq } from "drizzle-orm";
import { businesses, db, usage, users, type Business } from "@wakeelak/db";

export type PlanId = "trial" | "starter" | "growth" | "business";
export type Feature = "whatsapp" | "booking" | "invoices";

export type Plan = {
  id: PlanId;
  name: string;
  /** السعر الشهري بالدولار (للعرض فقط؛ السعر الفعلي في Stripe). */
  priceUsd: number;
  conversations: number;
  members: number;
  features: readonly Feature[];
  blurb: string;
};

/** الباقات كما في المخطط. التجربة تفتح كل شيء بحد محادثات أقل حتى يجرّب المحل المنتج كاملاً. */
export const PLANS: Record<PlanId, Plan> = {
  trial: { id: "trial", name: "تجربة مجانية", priceUsd: 0, conversations: 200, members: 5, features: ["whatsapp", "booking", "invoices"], blurb: "14 يوماً بكل المزايا" },
  starter: { id: "starter", name: "البداية", priceUsd: 29, conversations: 500, members: 2, features: [], blurb: "ودجت الموقع ووكيل الردود" },
  growth: { id: "growth", name: "النمو", priceUsd: 79, conversations: 2000, members: 5, features: ["whatsapp", "booking", "invoices"], blurb: "واتساب، المواعيد، والفواتير" },
  business: { id: "business", name: "الأعمال", priceUsd: 149, conversations: 6000, members: 15, features: ["whatsapp", "booking", "invoices"], blurb: "للفروع والفرق الأكبر" },
};
export const PAID_PLANS: PlanId[] = ["starter", "growth", "business"];

export const FEATURE_LABELS: Record<Feature, string> = { whatsapp: "واتساب", booking: "وكيل المواعيد والتذكيرات", invoices: "الفواتير وتذكيرات الدفع" };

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

export async function memberCount(businessId: string) {
  const [row] = await db.select({ n: count() }).from(users).where(eq(users.businessId, businessId));
  return row?.n ?? 0;
}

export class PlanLimitError extends Error {
  constructor(message: string) { super(message); }
}

/** يُرمى عند إضافة عضو يتجاوز حد الباقة. */
export async function assertCanAddMember(b: BillingFields & { id: string }) {
  const ent = entitlements(b);
  if ((await memberCount(b.id)) >= ent.plan.members) {
    throw new PlanLimitError(`باقة «${ent.plan.name}» تسمح بـ ${ent.plan.members} أعضاء. رقِّ الباقة لإضافة المزيد.`);
  }
}

export function featureError(f: Feature, b: BillingFields) {
  const ent = entitlements(b);
  if (!ent.active) return "اشتراكك غير فعّال. فعّله من صفحة الاشتراك لاستخدام هذه الميزة.";
  return `${FEATURE_LABELS[f]} غير متاحة في باقة «${ent.plan.name}». رقِّ الباقة من صفحة الاشتراك.`;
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
