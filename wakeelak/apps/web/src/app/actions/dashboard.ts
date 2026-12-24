"use server";
import { revalidatePath } from "next/cache";
import type { Role } from "@wakeelak/db/schema";
import { userWith } from "@/lib/auth";
import { EmailTakenError } from "@/lib/data/accounts";
import { updateBusiness } from "@/lib/data/business";
import { createService, deleteService, toggleService } from "@/lib/data/services";
import { PlanLimitError } from "@wakeelak/agent";
import { checkMemberLimit } from "@/lib/data/billing";
import { addMember, getMember, removeMember, setMemberRole } from "@/lib/data/team";
import { assignableRoles, canManageMember } from "@/lib/permissions";
import { getT } from "@/lib/i18n";
import { memberSchema, parseForm, serviceSchema, settingsSchema, type FormState } from "@/lib/validation";
import { translateMsg } from "@wakeelak/i18n";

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
export async function addMemberAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("team:manage");
  if (!user) return denied();
  const { t } = await getT();
  const parsed = parseForm(memberSchema, form, t);
  if ("error" in parsed) return { error: parsed.error };
  if (!assignableRoles(user.role).includes(parsed.data.role)) return { error: t("team.cantAssign") };
  try {
    await checkMemberLimit(user.business.id);
    await addMember(user.business.id, parsed.data);
  } catch (e) {
    if (e instanceof PlanLimitError) return { error: translateMsg(t, e.message) };
    if (e instanceof EmailTakenError) return { error: t("team.emailTaken") };
    throw e;
  }
  revalidatePath("/dashboard/team");
  return { ok: t("team.added", { name: parsed.data.name }) };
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
