"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { setSubscription, PAID_PLANS, type PlanId } from "@wakeelak/agent";
import { businesses, db, platformFeedback } from "@wakeelak/db";
import { appUrl } from "@/lib/app-url";
import { requireUser } from "@/lib/auth";
import { FEEDBACK_KINDS, notifyAdmins, replyToFeedback } from "@/lib/data/feedback";
import { mayTouch } from "@/lib/data/platform-team";
import { platformCan, type PlatformPermission } from "@/lib/platform";
import { tooManyAttempts } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";

/** Feedback from a business owner or their team to the platform team. */
export async function sendFeedbackAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const { t } = await getT();
  if (user.support) return { error: t("common.denied") };
  const body = String(form.get("body") ?? "").replaceAll("\u0000", "").trim();
  const kind = String(form.get("kind") ?? "other");
  if (body.length < 3) return { error: t("fb.required") };
  if (body.length > 2000) return { error: t("fb.tooLong") };
  if (tooManyAttempts(`feedback:${user.id}`, 20, 3_600_000)) return { error: t("fb.tooMany") };
  const page = (await headers()).get("referer")?.replace(/^https?:\/\/[^/]+/, "").slice(0, 200) ?? null;
  const [saved] = await db.insert(platformFeedback).values({
    businessId: user.business.id, userId: user.id, body,
    kind: (FEEDBACK_KINDS as readonly string[]).includes(kind) ? kind : "other", page,
  }).returning({ id: platformFeedback.id });
  const url = await appUrl();
  // after the response: a slow mail server doesn't keep the sender waiting
  after(() => notifyAdmins(saved.id, url));
  return { ok: t("fb.thanks") };
}

async function admin(permission: PlatformPermission) {
  const user = await requireUser();
  if (user.support || !platformCan(user.platform, permission)) throw new Error("forbidden");
  return user;
}

/** An action on a business: assistants can do nothing to the platform owner's own. */
async function onBusiness(permission: PlatformPermission, id: string) {
  const user = await admin(permission);
  if (!(await mayTouch(user.platform!, id))) throw new Error("forbidden");
  const [b] = await db.select().from(businesses).where(eq(businesses.id, id)).limit(1);
  return b && !b.internal ? b : null;
}

const DAY = 86_400_000;

/** تمديد التجربة: من الآن أو من نهايتها الحالية، أيهما أبعد. */
export async function extendTrialAction(form: FormData) {
  const id = String(form.get("id"));
  const days = Math.min(90, Math.max(1, Number(form.get("days") ?? 14)));
  const b = await onBusiness("subscriptions", id);
  if (!b) return;
  const from = Math.max(Date.now(), b.trialEndsAt.getTime());
  await setSubscription(id, { plan: "trial", status: "trialing", trialEndsAt: new Date(from + days * DAY) });
  revalidatePath("/admin");
}

/** تفعيل باقة يدوياً (محلات التجربة التي تدفع خارج Stripe) لمدة 30 يوماً. */
export async function setPlanAction(form: FormData) {
  const id = String(form.get("id"));
  const plan = String(form.get("plan")) as PlanId;
  if (!(await onBusiness("subscriptions", id)) || !PAID_PLANS.includes(plan)) return;
  await setSubscription(id, { plan, status: "active", currentPeriodEnd: new Date(Date.now() + 30 * DAY) });
  revalidatePath("/admin");
}

export async function suspendAction(form: FormData) {
  const id = String(form.get("id"));
  const b = await onBusiness("suspend", id);
  if (!b) return;
  if (b.plan === "trial") await setSubscription(id, { status: "trialing", trialEndsAt: new Date(Date.now() - 1000) });
  else await setSubscription(id, { status: "canceled", currentPeriodEnd: new Date(Date.now() - 1000) });
  revalidatePath("/admin");
}

export async function resolveFeedbackAction(form: FormData) {
  await admin("feedback");
  await db.update(platformFeedback).set({ resolvedAt: new Date() }).where(eq(platformFeedback.id, String(form.get("id"))));
  revalidatePath("/admin");
}

export async function replyFeedbackAction(_: FormState, form: FormData): Promise<FormState> {
  await admin("feedback");
  const { t } = await getT();
  const reply = String(form.get("reply") ?? "").replaceAll("\u0000", "").trim();
  if (reply.length < 2) return { error: t("adm.replyRequired") };
  if (reply.length > 4000) return { error: t("fb.tooLong") };
  const result = await replyToFeedback(String(form.get("id")), reply, await appUrl());
  revalidatePath("/admin");
  if (result === "missing") return { error: t("common.denied") };
  return { ok: t(result === "sent" ? "adm.replySent" : result === "saved" ? "adm.replySaved" : "adm.replyFailed") };
}
