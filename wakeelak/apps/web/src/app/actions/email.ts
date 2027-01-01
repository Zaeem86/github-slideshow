"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assistEmail, connectImap, disconnectEmail, EMAIL_NOTIFY, gmailSignInConfigured, gmailSignInUrl, setEmailSettings, trashEmails } from "@wakeelak/channels";
import { enqueueInbound } from "@wakeelak/queue";
import { appUrl } from "@/lib/app-url";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { unwantedIds } from "@/lib/data/email";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import { emailConnectSchema, parseForm, type FormState } from "@/lib/validation";

const PAGE = "/dashboard/email";
const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function connectImapAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("email:manage");
  if (!user) return denied();
  const { t } = await getT();
  const blocked = await planBlocks(user.business.id, "email");
  if (blocked) return { error: blocked };
  if (tooManyAttempts(`email:${user.business.id}`, 5, 10 * 60_000)) return { error: t("eml.tooMany") };
  const p = parseForm(emailConnectSchema, form, t);
  if ("error" in p) return { error: p.error };
  // app passwords are shown in groups of four; the spaces are not part of them
  const password = /^([a-z]{4} ){3}[a-z]{4}$/i.test(p.data.password) ? p.data.password.replaceAll(" ", "") : p.data.password;
  const r = await connectImap(user.business.id, { ...p.data, password });
  if (!r.ok) return { error: t(`eml.result.${r.why}`) };
  revalidatePath(PAGE);
  return { ok: t("eml.result.connected") };
}

export async function connectGmailAction() {
  const user = await userWith("email:manage");
  if (!user || !gmailSignInConfigured() || (await planBlocks(user.business.id, "email"))) return;
  redirect(gmailSignInUrl(user.id, `${await appUrl()}/api/oauth/gmail/callback`));
}

export async function disconnectEmailAction() {
  const user = await userWith("email:manage");
  if (!user) return;
  await disconnectEmail(user.business.id);
  revalidatePath(PAGE);
}

export async function saveEmailSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("email:manage");
  if (!user) return denied();
  const notify = EMAIL_NOTIFY.find((v) => v === form.get("notify"));
  if (!notify) return denied();
  await setEmailSettings(user.business.id, { autoReply: form.get("autoReply") === "on", notify });
  revalidatePath(PAGE);
  return { ok: (await getT()).t("settings.saved") };
}

async function trash(businessId: string, ids: string[]): Promise<FormState> {
  const { t } = await getT();
  try {
    await trashEmails(businessId, ids);
  } catch (e) {
    console.error("[email] trash:", (e as Error).message);
    revalidatePath(PAGE);
    return { error: t("eml.trashFailed") };
  }
  revalidatePath(PAGE);
  return { ok: t("eml.trashed") };
}

export async function trashEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("email:manage");
  const id = String(form.get("id") ?? "");
  if (!user || !UUID.test(id)) return denied();
  return trash(user.business.id, [id]);
}

export async function trashUnwantedAction(_: FormState): Promise<FormState> {
  const user = await userWith("email:manage");
  if (!user) return denied();
  return trash(user.business.id, await unwantedIds(user.business.id));
}

export async function assistEmailAction(form: FormData) {
  const user = await userWith("email:manage");
  const id = String(form.get("id") ?? "");
  if (!user || !UUID.test(id) || (await planBlocks(user.business.id, "email"))) return;
  const conversationId = await assistEmail(user.business.id, id);
  if (!conversationId) return;
  await enqueueInbound(conversationId);
  redirect(`/dashboard/inbox/${conversationId}`);
}
