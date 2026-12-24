"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth";
import { checkCredentials, createBusinessWithOwner, EmailTakenError } from "@/lib/data/accounts";
import { getT } from "@/lib/i18n";
import { clearAttempts, tooManyAttempts } from "@/lib/rate-limit";
import { LEGAL_VERSION } from "@/lib/legal";
import { loginSchema, parseForm, signupSchema, type FormState } from "@/lib/validation";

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
