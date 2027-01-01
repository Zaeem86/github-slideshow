"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser, SUPPORT_COOKIE, userWith } from "@/lib/auth";
import { grantSupport, revokeSupport, startVisit } from "@/lib/data/support";
import { getT } from "@/lib/i18n";
import { mayTouch } from "@/lib/data/platform-team";
import { platformCan } from "@/lib/platform";

/** The owner lets the platform team look at the dashboard for a while. */
export async function grantSupportAction(form: FormData) {
  const user = await userWith("support:grant");
  if (!user) return;
  await grantSupport(user.business.id, user.id, Number(form.get("hours")));
  revalidatePath("/dashboard", "layout");
}

export async function revokeSupportAction() {
  const user = await userWith("support:grant");
  if (!user) return;
  await revokeSupport(user.business.id);
  revalidatePath("/dashboard", "layout");
}

/** A platform admin opens a business that allowed it. */
export async function enterSupportAction(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("id"));
  if (user.support || !platformCan(user.platform, "support") || !(await mayTouch(user.platform!, id))) return;
  const visit = await startVisit(id, user.email);
  if (!visit) {
    const { t } = await getT();
    throw new Error(t("diag.access.none"));
  }
  (await cookies()).set(SUPPORT_COOKIE, visit.token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: visit.expiresAt,
  });
  redirect("/dashboard");
}
