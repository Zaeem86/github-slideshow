"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Role } from "@wakeelak/db/schema";
import { userWith } from "@/lib/auth";
import { EmailTakenError } from "@/lib/data/accounts";
import { updateBusiness } from "@/lib/data/business";
import { createService, deleteService, toggleService, updateService } from "@/lib/data/services";
import { PlanLimitError } from "@wakeelak/agent";
import { checkMemberLimit } from "@/lib/data/billing";
import { cancelInvitation, createInvitation, hasOpenInvitation, INVITE_DAYS, renewInvitation } from "@/lib/data/invites";
import { getMember, removeMember, setMemberRole } from "@/lib/data/team";
import { appUrl } from "@/lib/app-url";
import { inviteEmail } from "@/lib/emails";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { assignableRoles, canManageMember } from "@/lib/permissions";
import { getT } from "@/lib/i18n";
import { inviteSchema, parseForm, serviceSchema, settingsSchema, type FormState } from "@/lib/validation";
import { toLocale, translateMsg, type Locale, type T } from "@wakeelak/i18n";

const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

/* Settings */
export async function saveSettings(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const parsed = parseForm(settingsSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  await updateBusiness(user.business.id, parsed.data);
  revalidatePath("/dashboard", "layout");
  return { ok: t("settings.saved") };
}

/* Services */
export async function addService(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("services:manage");
  if (!user) return denied();
  const { t } = await getT();
  const parsed = parseForm(serviceSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  const { name, price, durationMin } = parsed.data;
  await createService(user.business.id, { name, durationMin, priceMinor: Math.round(price * 100) });
  revalidatePath("/dashboard/services");
  return { ok: t("services.added", { name }) };
}

export async function updateServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("services:manage");
  if (!user) return denied();
  const { t } = await getT();
  const parsed = parseForm(serviceSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  const id = z.uuid().safeParse(str(form, "id"));
  const { name, price, durationMin } = parsed.data;
  if (!id.success || !(await updateService(user.business.id, id.data, { name, durationMin, priceMinor: Math.round(price * 100) }))) return { error: t("svc.gone") };
  revalidatePath("/dashboard/services");
  redirect("/dashboard/services");
}

export async function toggleServiceAction(form: FormData) {
  const user = await userWith("services:manage");
  if (!user) return;
  await toggleService(user.business.id, str(form, "id"));
  revalidatePath("/dashboard/services");
}

export async function deleteServiceAction(form: FormData) {
  const user = await userWith("services:manage");
  if (!user) return;
  await deleteService(user.business.id, str(form, "id"));
  revalidatePath("/dashboard/services");
}

/* Team */

/**
 * Emails the invitation link. Without email sending, or if it fails, the link is shown to the inviter to pass on
 * themselves, so inviting still works on a server without SMTP.
 */
async function deliverInvite(t: T, p: { token: string; email: string; name: string; locale: Locale; inviter: string; business: string }, okKey: "team.invited" | "team.resent"): Promise<FormState> {
  const link = `${await appUrl()}/invite/${p.token}`;
  if (!mailConfigured()) return { ok: t("team.linkOnly", { name: p.name }), link };
  try {
    await sendMail(inviteEmail(p.locale, { to: p.email, name: p.name, inviter: p.inviter, business: p.business, link, days: INVITE_DAYS }));
  } catch (e) {
    console.error(e);
    return { error: t("team.mailFailed", { name: p.name }), link };
  }
  return { ok: t(okKey, { email: p.email }) };
}

export async function inviteMemberAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("team:manage");
  if (!user) return denied();
  const { t } = await getT();
  const parsed = parseForm(inviteSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  const { name, email, role, locale } = parsed.data;
  if (!assignableRoles(user.role).includes(role)) return { error: t("team.cantAssign") };
  let token: string;
  try {
    // re-inviting the same email replaces its open invitation, so it takes no extra place
    if (!(await hasOpenInvitation(user.business.id, email))) await checkMemberLimit(user.business.id);
    token = await createInvitation(user.business.id, { name, email, role, locale }, user.id);
  } catch (e) {
    if (e instanceof PlanLimitError) return { error: translateMsg(t, e.message) };
    if (e instanceof EmailTakenError) return { error: t("team.emailTaken") };
    throw e;
  }
  revalidatePath("/dashboard/team");
  return deliverInvite(t, { token, email, name, locale, inviter: user.name, business: user.business.name }, "team.invited");
}

export async function resendInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("team:manage");
  if (!user) return denied();
  const { t } = await getT();
  const inv = await renewInvitation(user.business.id, str(form, "id"));
  if (!inv) return { error: t("common.notFound") };
  revalidatePath("/dashboard/team");
  return deliverInvite(t, { token: inv.token, email: inv.email, name: inv.name, locale: toLocale(inv.locale), inviter: user.name, business: user.business.name }, "team.resent");
}

export async function cancelInviteAction(form: FormData) {
  const user = await userWith("team:manage");
  if (!user) return;
  await cancelInvitation(user.business.id, str(form, "id"));
  revalidatePath("/dashboard/team");
}

export async function changeRoleAction(form: FormData) {
  const user = await userWith("team:manage");
  if (!user) return;
  const role = str(form, "role") as Role;
  const target = await getMember(user.business.id, str(form, "id"));
  if (!target || !canManageMember(user, target) || !assignableRoles(user.role).includes(role)) return;
  await setMemberRole(user.business.id, target.id, role);
  revalidatePath("/dashboard/team");
}

export async function removeMemberAction(form: FormData) {
  const user = await userWith("team:manage");
  if (!user) return;
  const target = await getMember(user.business.id, str(form, "id"));
  if (!target || !canManageMember(user, target)) return;
  await removeMember(user.business.id, target.id);
  revalidatePath("/dashboard/team");
}
