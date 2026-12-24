"use server";
import { revalidatePath } from "next/cache";
import { checkPhoneNumber, WhatsAppError } from "@wakeelak/channels";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { connectWhatsApp, disconnectWhatsApp, NumberTakenError, rotateCalendarToken, setRemindersEnabled } from "@/lib/data/channels";
import { getT } from "@/lib/i18n";
import { parseForm, whatsappSchema, type FormState } from "@/lib/validation";

const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });

export async function connectWhatsAppAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return denied();
  const { t } = await getT();
  const blocked = await planBlocks(user.business.id, "whatsapp");
  if (blocked) return { error: blocked };
  const p = parseForm(whatsappSchema, form, t);
  if ("error" in p) return { error: p.error };
  let display: string;
  try {
    display = await checkPhoneNumber({ phoneNumberId: p.data.phoneNumberId, token: p.data.token });
  } catch (e) {
    if (e instanceof WhatsAppError) return { error: t("set.waRejected", { reason: e.message }) };
    return { error: t("set.waUnreachable") };
  }
  try {
    await connectWhatsApp(user.business.id, { ...p.data, displayName: display });
  } catch (e) {
    if (e instanceof NumberTakenError) return { error: t("set.waTaken") };
    if (e instanceof Error && e.message.includes("ENCRYPTION_KEY")) return { error: t("set.waNoKey") };
    throw e;
  }
  revalidatePath("/dashboard", "layout");
  return { ok: t("set.waDone", { name: display }) };
}

export async function disconnectWhatsAppAction() {
  const user = await userWith("settings:edit");
  if (!user) return;
  await disconnectWhatsApp(user.business.id);
  revalidatePath("/dashboard", "layout");
}

export async function toggleRemindersAction(form: FormData) {
  const user = await userWith("settings:edit");
  if (!user) return;
  await setRemindersEnabled(user.business.id, form.get("enabled") === "1");
  revalidatePath("/dashboard/settings");
}

export async function rotateCalendarAction() {
  const user = await userWith("settings:edit");
  if (!user) return;
  await rotateCalendarToken(user.business.id);
  revalidatePath("/dashboard/settings");
}
