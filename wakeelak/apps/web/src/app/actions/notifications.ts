"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NOTIFY_EVENTS } from "@wakeelak/agent";
import { isPushEndpoint, pushAvailable, removePushSubscription, savePushSubscription, sendTestPush } from "@wakeelak/channels";
import { sessionHash, userWith } from "@/lib/auth";
import { markSeen, setNotificationSettings } from "@/lib/data/notifications";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import type { FormState } from "@/lib/validation";

const key = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);
const subscription = z.object({ endpoint: z.string().max(1000).refine(isPushEndpoint), keys: z.object({ p256dh: key.min(80), auth: key.min(16) }) });

/** This browser asks to be notified. Every member may, for their own devices. */
export async function savePushAction(input: unknown): Promise<boolean> {
  const user = await userWith("dashboard:view");
  const parsed = subscription.safeParse(input);
  const session = await sessionHash();
  if (!user || !session || !parsed.success || !pushAvailable()) return false;
  await savePushSubscription(user.id, session, { endpoint: parsed.data.endpoint, ...parsed.data.keys });
  return true;
}

export async function removePushAction(endpoint: string) {
  const user = await userWith("dashboard:view");
  if (user) await removePushSubscription(user.id, String(endpoint).slice(0, 1000));
}

export async function testPushAction(): Promise<string> {
  const user = await userWith("dashboard:view");
  const { t, locale } = await getT();
  if (!user) return t("common.denied");
  if (tooManyAttempts(`push-test:${user.id}`, 6, 10 * 60_000)) return t("auth.tooMany");
  const sent = await sendTestPush(user.id, locale, user.business.name);
  return t(sent ? "ntf.testSent" : "ntf.testFailed");
}

export async function markSeenAction() {
  const user = await userWith("dashboard:view");
  if (!user) return;
  await markSeen(user.id);
  revalidatePath("/dashboard", "layout");
}

export async function saveNotificationSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  const { t } = await getT();
  if (!user) return { error: t("common.denied") };
  const who = form.get("who") === "team" ? "team" as const : "managers" as const;
  const ticked = form.getAll("event").map(String);
  await setNotificationSettings(user.business.id, { notifyWho: who, notifyEvents: NOTIFY_EVENTS.filter((e) => ticked.includes(e)) });
  revalidatePath("/dashboard/settings");
  return { ok: t("settings.saved") };
}
