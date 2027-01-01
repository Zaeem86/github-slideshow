"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { sessionHash, userWith, type CurrentUser } from "@/lib/auth";
import { EmailTakenError } from "@/lib/data/accounts";
import { cancelEmailChange, ChangeInvalidError, changePassword, confirmEmailChange, EMAIL_CHANGE_MINUTES, emailChangeByToken, requestEmailChange, setName, WrongPasswordError } from "@/lib/data/profile";
import { isTokenShape } from "@/lib/data/tokens";
import { appUrl } from "@/lib/app-url";
import { confirmEmailEmail, emailChangedEmail } from "@/lib/emails";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import { accountEmailSchema, accountNameSchema, accountPasswordSchema, parseForm, type FormState } from "@/lib/validation";
import { toLocale, translator, type T } from "@wakeelak/i18n";
import type { z } from "zod";

/** The signed-in member (never a support visit) and the checked form, or the message to show. */
async function own<S extends z.ZodType>(schema: S, form: FormData): Promise<{ user: CurrentUser; data: z.infer<S>; t: T; locale: Awaited<ReturnType<typeof getT>>["locale"] } | { error: string }> {
  const { t, locale } = await getT();
  const user = await userWith("dashboard:view");
  if (!user) return { error: t("common.denied") };
  const p = parseForm(schema, form, t);
  return "error" in p ? { error: p.error } : { user, data: p.data, t, locale };
}

/** Guessing the current password from a browser left signed in is limited. */
const limited = (userId: string) => tooManyAttempts(`account:${userId}`, 8);

export async function saveNameAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await own(accountNameSchema, form);
  if ("error" in r) return r;
  await setName(r.user.id, r.data.name);
  revalidatePath("/dashboard", "layout");
  return { ok: r.t("settings.saved") };
}

/** Sends the confirmation link to the new address. The sign-in email stays as it is until it is used. */
export async function changeEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await own(accountEmailSchema, form);
  if ("error" in r) return r;
  if (!mailConfigured()) return { error: r.t("acct.noMail") };
  if (limited(r.user.id)) return { error: r.t("auth.tooMany") };
  let token: string | null;
  try {
    token = await requestEmailChange(r.user.id, r.data.email, r.data.current);
  } catch (e) {
    if (e instanceof WrongPasswordError) return { error: r.t("acct.wrongPassword") };
    if (e instanceof EmailTakenError) return { error: r.t("team.emailTaken") };
    throw e;
  }
  if (!token) return { error: r.t("acct.sameEmail") };
  // a few an hour: nobody's inbox is to be filled from here
  if (tooManyAttempts(`email-change:${r.user.id}`, 5, 60 * 60_000)) return { error: r.t("auth.tooMany") };
  try {
    await sendMail(confirmEmailEmail(r.locale, { to: r.data.email, name: r.user.name, link: `${await appUrl()}/confirm-email/${token}`, minutes: EMAIL_CHANGE_MINUTES }));
  } catch (e) {
    console.error("email confirmation failed", (e as Error).message);
    await cancelEmailChange(r.user.id);
    return { error: r.t("acct.mailFailed") };
  }
  revalidatePath("/dashboard/account");
  return { ok: r.t("acct.confirmSent", { email: r.data.email, minutes: EMAIL_CHANGE_MINUTES }) };
}

export async function cancelEmailChangeAction() {
  const user = await userWith("dashboard:view");
  if (!user) return;
  await cancelEmailChange(user.id);
  revalidatePath("/dashboard/account");
}

/** From the link in the new mailbox. Works without being signed in; the password shows whose link it is. */
export async function confirmEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const token = String(form.get("token") ?? "");
  const password = String(form.get("current") ?? "").slice(0, 200);
  const change = isTokenShape(token) ? await emailChangeByToken(token) : null;
  // answers in the language of the page: the account's own
  const locale = change ? toLocale(change.locale ?? change.businessLocale) : (await getT()).locale;
  const t = translator(locale);
  if (!change) return { error: t("acct.linkInvalid") };
  if (limited(change.userId)) return { error: t("auth.tooMany") };
  let done;
  try {
    done = await confirmEmailChange(token, password);
  } catch (e) {
    if (e instanceof WrongPasswordError) return { error: t("acct.wrongPassword") };
    if (e instanceof ChangeInvalidError) return { error: t("acct.linkInvalid") };
    if (e instanceof EmailTakenError) return { error: t("team.emailTaken") };
    throw e;
  }
  // the old address is told, in case it wasn't its owner who changed it
  await sendMail(emailChangedEmail(locale, { to: done.oldEmail, name: done.name, email: done.email }))
    .catch((e) => console.error("email change notice failed", (e as Error).message));
  redirect(`/confirm-email/done?lang=${locale}`);
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await own(accountPasswordSchema, form);
  if ("error" in r) return r;
  if (limited(r.user.id)) return { error: r.t("auth.tooMany") };
  try {
    await changePassword(r.user.id, r.data.current, r.data.password, await sessionHash());
  } catch (e) {
    if (e instanceof WrongPasswordError) return { error: r.t("acct.wrongPassword") };
    throw e;
  }
  return { ok: r.t("acct.passwordChanged") };
}
