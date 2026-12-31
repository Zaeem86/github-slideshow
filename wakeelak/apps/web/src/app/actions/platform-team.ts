"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { isLocale, toLocale, translator } from "@wakeelak/i18n";
import { appUrl } from "@/lib/app-url";
import { requireUser, startSession } from "@/lib/auth";
import { EmailTakenError } from "@/lib/data/accounts";
import {
  acceptPlatformInvite, cancelPlatformInvite, invitePlatformAssistant, PLATFORM_INVITE_DAYS, platformInviteByToken,
  PlatformInviteInvalidError, removeAssistant, setAssistantPermissions,
} from "@/lib/data/platform-team";
import { isTokenShape } from "@/lib/data/tokens";
import { platformInviteEmail } from "@/lib/emails";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";

/** The team is the owner's to choose: an assistant can change nothing here, their own rights included. */
async function owner() {
  const user = await requireUser();
  if (user.support || !user.platform?.owner) throw new Error("forbidden");
  return user;
}

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const ticked = (form: FormData) => form.getAll("permission").map(String);

export async function invitePlatformAssistantAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await owner();
  const { t } = await getT();
  const name = str(form, "name").trim();
  const email = z.email().max(254).safeParse(str(form, "email").trim());
  const locale = str(form, "locale");
  if (name.length < 2 || name.length > 80 || !email.success || !isLocale(locale)) return { error: t("pt.badInvite") };
  let token: string;
  try {
    token = await invitePlatformAssistant({ name, email: email.data, locale, permissions: ticked(form) });
  } catch (e) {
    if (e instanceof EmailTakenError) return { error: t("pt.emailTaken") };
    throw e;
  }
  revalidatePath("/admin/team");
  // without email sending, or if it fails, the owner passes the link on themselves
  const link = `${await appUrl()}/join-team/${token}`;
  if (!mailConfigured()) return { ok: t("team.linkOnly", { name }), link };
  try {
    await sendMail(platformInviteEmail(locale, { to: email.data, name, inviter: user.name, link, days: PLATFORM_INVITE_DAYS }));
  } catch (e) {
    console.error(e);
    return { error: t("team.mailFailed", { name }), link };
  }
  return { ok: t("team.invited", { email: email.data }) };
}

export async function cancelPlatformInviteAction(form: FormData) {
  await owner();
  await cancelPlatformInvite(z.uuid().parse(str(form, "id")));
  revalidatePath("/admin/team");
}

export async function saveAssistantAction(_: FormState, form: FormData): Promise<FormState> {
  await owner();
  const { t } = await getT();
  await setAssistantPermissions(z.uuid().parse(str(form, "id")), ticked(form));
  revalidatePath("/admin/team");
  return { ok: t("settings.saved") };
}

export async function removeAssistantAction(form: FormData) {
  await owner();
  await removeAssistant(z.uuid().parse(str(form, "id")));
  revalidatePath("/admin/team");
}

/** From the invitation link: the assistant chooses a password and is signed in. */
export async function acceptPlatformInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const token = str(form, "token");
  const password = str(form, "password");
  const invite = isTokenShape(token) ? await platformInviteByToken(token) : null;
  const t = translator(invite ? toLocale(invite.locale) : (await getT()).locale);
  if (!invite) return { error: t("join.invalidBody") };
  if (password.length < 8 || password.length > 200) return { error: t("auth.passwordHint") };
  try {
    const { userId } = await acceptPlatformInvite(token, password);
    await startSession(userId);
  } catch (e) {
    if (e instanceof PlatformInviteInvalidError) return { error: t("join.invalidBody") };
    if (e instanceof EmailTakenError) return { error: t("team.emailTaken") };
    throw e;
  }
  redirect("/admin");
}
