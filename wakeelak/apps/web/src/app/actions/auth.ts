"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth";
import { checkCredentials, createBusinessWithOwner, EmailTakenError } from "@/lib/data/accounts";
import { clearAttempts, tooManyAttempts } from "@/lib/rate-limit";
import { loginSchema, parseForm, signupSchema, type FormState } from "@/lib/validation";

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const parsed = parseForm(signupSchema, form);
  if ("error" in parsed) return { error: parsed.error };
  try {
    const { userId } = await createBusinessWithOwner(parsed.data);
    await startSession(userId);
  } catch (e) {
    if (e instanceof EmailTakenError) return { error: "هذا البريد مسجّل مسبقاً. سجّل الدخول بدلاً من ذلك." };
    throw e;
  }
  redirect("/dashboard");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = parseForm(loginSchema, form);
  if ("error" in parsed) return { error: parsed.error };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${ip}:${parsed.data.email}`;
  if (tooManyAttempts(key)) return { error: "محاولات كثيرة. حاول مرة أخرى بعد 15 دقيقة." };
  const userId = await checkCredentials(parsed.data.email, parsed.data.password);
  if (!userId) return { error: "البريد أو كلمة المرور غير صحيحة." };
  clearAttempts(key);
  await startSession(userId);
  redirect("/dashboard");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
