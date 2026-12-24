"use server";
import { redirect } from "next/navigation";
import { PAID_PLANS, type PlanId } from "@wakeelak/agent";
import { createCheckout, createPortal, StripeError, stripeConfigured } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { userWith } from "@/lib/auth";
import { billingRow } from "@/lib/data/billing";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";

export async function checkoutAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("billing:manage");
  if (!user) return { error: t("bill.ownerOnly") };
  const plan = String(form.get("plan")) as PlanId;
  if (!PAID_PLANS.includes(plan)) return { error: t("bill.unknownPlan") };
  if (!stripeConfigured()) return { error: t("bill.offlineShort") };
  const b = await billingRow(user.business.id);
  if (b.stripeSubscriptionId && b.subscriptionStatus !== "canceled") return { error: t("bill.hasSub") };
  let url: string;
  try {
    url = await createCheckout({ business: b, email: user.email, plan, appUrl: await appUrl(), locale: (await getT()).locale });
  } catch (e) {
    if (e instanceof StripeError) return { error: t("bill.checkoutFailed", { reason: e.message }) };
    throw e;
  }
  redirect(url);
}

export async function portalAction(_: FormState): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("billing:manage");
  if (!user) return { error: t("bill.ownerOnly") };
  const b = await billingRow(user.business.id);
  if (!b.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) return { error: t("bill.noSub") };
  let url: string;
  try {
    url = await createPortal(b.stripeCustomerId, await appUrl(), (await getT()).locale);
  } catch (e) {
    if (e instanceof StripeError) return { error: t("bill.portalFailed", { reason: e.message }) };
    throw e;
  }
  redirect(url);
}
