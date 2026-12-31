"use server";
import { redirect } from "next/navigation";
import { endSession, userWith } from "@/lib/auth";
import { deleteBusiness, PlatformOwnerError } from "@/lib/data/account";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";

export async function deleteAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("account:delete");
  if (!user) return { error: t("set.deleteOwnerOnly") };
  if (String(form.get("confirm") ?? "").trim() !== user.business.name) return { error: t("set.deleteMismatch", { name: user.business.name }) };
  try {
    await deleteBusiness(user.business.id);
  } catch (e) {
    if (e instanceof PlatformOwnerError) return { error: t("pt.ownerCantDelete") };
    return { error: t("set.deleteStripeFailed") };
  }
  await endSession();
  redirect("/login?deleted=1");
}
