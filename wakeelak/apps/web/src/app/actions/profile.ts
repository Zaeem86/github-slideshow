"use server";
import { revalidatePath } from "next/cache";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { sessionHash, userWith, type CurrentUser } from "@/lib/auth";
import { EmailTakenError } from "@/lib/data/accounts";
import { changeEmail, changePassword, setName, WrongPasswordError } from "@/lib/data/profile";
import { emailChangedEmail } from "@/lib/emails";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import { accountEmailSchema, accountNameSchema, accountPasswordSchema, parseForm, type FormState } from "@/lib/validation";
import type { T } from "@wakeelak/i18n";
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

export async function changeEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const r = await own(accountEmailSchema, form);
  if ("error" in r) return r;
  if (limited(r.user.id)) return { error: r.t("auth.tooMany") };
  let old: string | null;
  try {
    old = await changeEmail(r.user.id, r.data.email, r.data.current);
  } catch (e) {
    if (e instanceof WrongPasswordError) return { error: r.t("acct.wrongPassword") };
    if (e instanceof EmailTakenError) return { error: r.t("team.emailTaken") };
    throw e;
  }
  if (!old) return { error: r.t("acct.sameEmail") };
  // the old address is told, in case it wasn't its owner who changed it
  if (mailConfigured()) {
    await sendMail(emailChangedEmail(r.locale, { to: old, name: r.user.name, email: r.data.email }))
      .catch((e) => console.error("email change notice failed", (e as Error).message));
  }
  revalidatePath("/dashboard", "layout");
  return { ok: r.t("acct.emailChanged", { email: r.data.email }) };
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
