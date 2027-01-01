"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth";
import { checkCredentials, createBusinessWithOwner, EmailTakenError } from "@/lib/data/accounts";
import { getT } from "@/lib/i18n";
import { clearAttempts, tooManyAttempts } from "@/lib/rate-limit";
import { LEGAL_VERSION } from "@/lib/legal";
import { acceptInviteSchema, forgotSchema, loginSchema, parseForm, resetSchema, signupSchema, type FormState } from "@/lib/validation";
import { toLocale, translateMsg, translator } from "@wakeelak/i18n";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { appUrl } from "@/lib/app-url";
import { resetEmail } from "@/lib/emails";
import { acceptInvitation, invitationByToken, InviteInvalidError, TeamFullError } from "@/lib/data/invites";
import { completePasswordReset, createPasswordReset, ResetInvalidError, RESET_MINUTES } from "@/lib/data/password-resets";
import { isTokenShape } from "@/lib/data/tokens";

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const parsed = parseForm(signupSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  try {
    const { userId } = await createBusinessWithOwner({ ...parsed.data, termsVersion: LEGAL_VERSION });
    await startSession(userId);
  } catch (e) {
    if (e instanceof EmailTakenError) return { error: t("auth.emailTaken") };
    throw e;
  }
  redirect("/dashboard");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const parsed = parseForm(loginSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${ip}:${parsed.data.email}`;
  if (tooManyAttempts(key)) return { error: t("auth.tooMany") };
  const userId = await checkCredentials(parsed.data.email, parsed.data.password);
  if (!userId) return { error: t("auth.badCredentials") };
  clearAttempts(key);
  await startSession(userId);
  redirect("/dashboard");
}

export async function logout() {
  await endSession();
  redirect("/login");
}

/* Invitations and forgotten passwords */

export async function acceptInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = parseForm(acceptInviteSchema, form);
  const inv = isTokenShape(String(form.get("token") ?? "")) ? await invitationByToken(String(form.get("token"))) : null;
  const t = translator(toLocale(inv?.locale));
  if (!inv) return { error: t("join.invalidBody") };
  if ("error" in parsed) return { error: translateMsg(t, parsed.error) };
  try {
    const { userId } = await acceptInvitation(parsed.data.token, parsed.data.password);
    await startSession(userId);
  } catch (e) {
    if (e instanceof InviteInvalidError) return { error: t("join.invalidBody") };
    if (e instanceof TeamFullError) return { error: t("join.teamFull") };
    if (e instanceof EmailTakenError) return { error: t("team.emailTaken") };
    throw e;
  }
  redirect("/dashboard");
}

/**
 * Always answers the same, whether or not the email has an account, and sends the email after answering,
 * so neither the reply nor its timing tells which addresses are registered.
 */
export async function forgotPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const parsed = parseForm(forgotSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  if (!mailConfigured()) return { error: t("pw.noMail") };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (tooManyAttempts(`forgot:${ip}`, 10) || tooManyAttempts(`forgot:${parsed.data.email}`, 3)) return { error: t("auth.tooMany") };
  const base = await appUrl();
  void (async () => {
    const r = await createPasswordReset(parsed.data.email);
    if (!r) return;
    const locale = toLocale(r.user.locale ?? r.user.businessLocale);
    await sendMail(resetEmail(locale, { to: r.user.email, name: r.user.name, link: `${base}/reset/${r.token}`, minutes: RESET_MINUTES }));
  })().catch((e) => console.error("password reset email failed", e));
  return { ok: t("pw.sent", { minutes: RESET_MINUTES }) };
}

export async function resetPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const parsed = parseForm(resetSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  if (!isTokenShape(parsed.data.token)) return { error: t("pw.invalidBody") };
  try {
    const { userId } = await completePasswordReset(parsed.data.token, parsed.data.password);
    await startSession(userId);
  } catch (e) {
    if (e instanceof ResetInvalidError) return { error: t("pw.invalidBody") };
    throw e;
  }
  redirect("/dashboard");
}
