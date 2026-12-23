"use server";
import { redirect } from "next/navigation";
import { PAID_PLANS, type PlanId } from "@wakeelak/agent";
import { createCheckout, createPortal, StripeError, stripeConfigured } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { userWith } from "@/lib/auth";
import { billingRow } from "@/lib/data/billing";
import type { FormState } from "@/lib/validation";

export async function checkoutAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("billing:manage");
  if (!user) return { error: "الاشتراك يديره مالك المحل فقط." };
  const plan = String(form.get("plan")) as PlanId;
  if (!PAID_PLANS.includes(plan)) return { error: "باقة غير معروفة." };
  if (!stripeConfigured()) return { error: "الدفع الإلكتروني غير مفعّل بعد. تواصل معنا لتفعيل الباقة." };
  const b = await billingRow(user.business.id);
  if (b.stripeSubscriptionId && b.subscriptionStatus !== "canceled") return { error: "لديك اشتراك قائم. غيّر الباقة من «إدارة الاشتراك»." };
  let url: string;
  try {
    url = await createCheckout({ business: b, email: user.email, plan, appUrl: await appUrl() });
  } catch (e) {
    if (e instanceof StripeError) return { error: `تعذّر بدء الدفع: ${e.message}` };
    throw e;
  }
  redirect(url);
}

export async function portalAction(_: FormState): Promise<FormState> {
  const user = await userWith("billing:manage");
  if (!user) return { error: "الاشتراك يديره مالك المحل فقط." };
  const b = await billingRow(user.business.id);
  if (!b.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) return { error: "لا يوجد اشتراك إلكتروني لإدارته." };
  let url: string;
  try {
    url = await createPortal(b.stripeCustomerId, await appUrl());
  } catch (e) {
    if (e instanceof StripeError) return { error: `تعذّر فتح بوابة الاشتراك: ${e.message}` };
    throw e;
  }
  redirect(url);
}
