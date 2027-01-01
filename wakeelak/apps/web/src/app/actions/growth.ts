"use server";
import { revalidatePath } from "next/cache";
import { buildBrief, HANDOFF_ALERTS, mailConfigured, MailError, sendBrief } from "@wakeelak/channels";
import { userWith } from "@/lib/auth";
import { getBusiness, setApprovalMode, setAssistantLook, setBriefSettings, setHandoffAlerts, setReviewSettings } from "@/lib/data/business";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import { assistantSettingsSchema, briefSettingsSchema, parseForm, reviewSettingsSchema, type FormState } from "@/lib/validation";

const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });

export async function saveBriefSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const p = parseForm(briefSettingsSchema, form, t);
  if ("error" in p) return { error: p.error };
  await setBriefSettings(user.business.id, { dailyBriefEnabled: form.get("enabled") === "on", dailyBriefHour: p.data.hour });
  revalidatePath("/dashboard/settings");
  return { ok: t("settings.saved") };
}

export async function saveAlertSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const who = HANDOFF_ALERTS.find((v) => v === form.get("who"));
  if (!who) return denied();
  await setHandoffAlerts(user.business.id, who);
  revalidatePath("/dashboard/settings");
  return { ok: t("settings.saved") };
}

export async function saveAssistantAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const p = parseForm(assistantSettingsSchema, form, t);
  if ("error" in p) return { error: p.error };
  await setAssistantLook(user.business.id, { assistantName: p.data.name || null, backdrop: p.data.backdrop, palette: p.data.palette });
  // the name and background are part of the dashboard's layout
  revalidatePath("/dashboard", "layout");
  return { ok: t("settings.saved") };
}

/** Sends today's summary to the person asking, so they can see what it looks like. */
export async function sendBriefNowAction(_: FormState): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t, locale } = await getT();
  if (!mailConfigured()) return { error: t("brief.noMail") };
  if (tooManyAttempts(`brief:${user.id}`, 3, 10 * 60_000)) return { error: t("brief.tooMany") };
  const b = await getBusiness(user.business.id);
  if (!b) return denied();
  try {
    await sendBrief(b, { email: user.email, name: user.name, locale }, await buildBrief(b));
  } catch (e) {
    if (e instanceof MailError) {
      console.error("[brief]", e.message);
      return { error: t("brief.sendFailed") };
    }
    throw e;
  }
  return { ok: t("brief.sent", { email: user.email }) };
}

export async function saveReviewSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const p = parseForm(reviewSettingsSchema, form, t);
  if ("error" in p) return { error: p.error };
  const enabled = form.get("enabled") === "on";
  if (enabled && !p.data.reviewUrl) return { error: t("v.reviewUrlRequired") };
  await setReviewSettings(user.business.id, { reviewRequestsEnabled: enabled, reviewUrl: p.data.reviewUrl });
  revalidatePath("/dashboard/settings");
  return { ok: t("settings.saved") };
}

export async function saveApprovalAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  await setApprovalMode(user.business.id, form.get("enabled") === "on");
  revalidatePath("/dashboard/settings");
  return { ok: t("settings.saved") };
}
