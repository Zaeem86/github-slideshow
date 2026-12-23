"use server";
import { redirect } from "next/navigation";
import { endSession, userWith } from "@/lib/auth";
import { deleteBusiness } from "@/lib/data/account";
import type { FormState } from "@/lib/validation";

export async function deleteAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("account:delete");
  if (!user) return { error: "حذف الحساب لمالك المحل فقط." };
  if (String(form.get("confirm") ?? "").trim() !== user.business.name) return { error: `اكتب اسم المحل «${user.business.name}» كما هو للتأكيد.` };
  try {
    await deleteBusiness(user.business.id);
  } catch {
    return { error: "تعذّر إلغاء الاشتراك في Stripe، فلم نحذف شيئاً. حاول مرة أخرى أو ألغِ الاشتراك أولاً." };
  }
  await endSession();
  redirect("/login?deleted=1");
}
