"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { setSubscription, PAID_PLANS, type PlanId } from "@wakeelak/agent";
import { businesses, db, platformFeedback } from "@wakeelak/db";
import { requireUser } from "@/lib/auth";
import { isPlatformAdmin } from "@/lib/platform";
import { tooManyAttempts } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";

const KINDS = ["idea", "bug", "praise", "other"] as const;

/** Feedback from a business owner or their team to the platform team. */
export async function sendFeedbackAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const { t } = await getT();
  const body = String(form.get("body") ?? "").trim();
  const kind = String(form.get("kind") ?? "other");
  if (body.length < 3) return { error: t("fb.required") };
  if (body.length > 2000) return { error: t("fb.tooLong") };
  if (tooManyAttempts(`feedback:${user.id}`, 20, 3_600_000)) return { error: t("fb.tooMany") };
  const page = (await headers()).get("referer")?.replace(/^https?:\/\/[^/]+/, "").slice(0, 200) ?? null;
  await db.insert(platformFeedback).values({
    businessId: user.business.id, userId: user.id, body,
    kind: (KINDS as readonly string[]).includes(kind) ? kind : "other", page,
  });
  return { ok: t("fb.thanks") };
}

async function admin() {
  const user = await requireUser();
  if (!isPlatformAdmin(user.email)) throw new Error("forbidden");
  return user;
}

const DAY = 86_400_000;

/** تمديد التجربة: من الآن أو من نهايتها الحالية، أيهما أبعد. */
export async function extendTrialAction(form: FormData) {
  await admin();
  const id = String(form.get("id"));
  const days = Math.min(90, Math.max(1, Number(form.get("days") ?? 14)));
  const [b] = await db.select({ trialEndsAt: businesses.trialEndsAt }).from(businesses).where(eq(businesses.id, id)).limit(1);
  if (!b) return;
  const from = Math.max(Date.now(), b.trialEndsAt.getTime());
  await setSubscription(id, { plan: "trial", status: "trialing", trialEndsAt: new Date(from + days * DAY) });
  revalidatePath("/admin");
}

/** تفعيل باقة يدوياً (محلات التجربة التي تدفع خارج Stripe) لمدة 30 يوماً. */
export async function setPlanAction(form: FormData) {
  await admin();
  const id = String(form.get("id"));
  const plan = String(form.get("plan")) as PlanId;
  if (!PAID_PLANS.includes(plan)) return;
  await setSubscription(id, { plan, status: "active", currentPeriodEnd: new Date(Date.now() + 30 * DAY) });
  revalidatePath("/admin");
}

export async function suspendAction(form: FormData) {
  await admin();
  const id = String(form.get("id"));
  const [b] = await db.select({ plan: businesses.plan }).from(businesses).where(eq(businesses.id, id)).limit(1);
  if (!b) return;
  if (b.plan === "trial") await setSubscription(id, { status: "trialing", trialEndsAt: new Date(Date.now() - 1000) });
  else await setSubscription(id, { status: "canceled", currentPeriodEnd: new Date(Date.now() - 1000) });
  revalidatePath("/admin");
}

export async function resolveFeedbackAction(form: FormData) {
  await admin();
  await db.update(platformFeedback).set({ resolvedAt: new Date() }).where(eq(platformFeedback.id, String(form.get("id"))));
  revalidatePath("/admin");
}
