"use server";
import { revalidatePath } from "next/cache";
import { checkPhoneNumber, WhatsAppError } from "@wakeelak/channels";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { connectWhatsApp, disconnectWhatsApp, NumberTakenError, rotateCalendarToken, setRemindersEnabled } from "@/lib/data/channels";
import { parseForm, whatsappSchema, type FormState } from "@/lib/validation";

const DENIED: FormState = { error: "لا تملك صلاحية هذا الإجراء." };

export async function connectWhatsAppAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return DENIED;
  const blocked = await planBlocks(user.business.id, "whatsapp");
  if (blocked) return { error: blocked };
  const p = parseForm(whatsappSchema, form);
  if ("error" in p) return { error: p.error };
  let display: string;
  try {
    display = await checkPhoneNumber({ phoneNumberId: p.data.phoneNumberId, token: p.data.token });
  } catch (e) {
    if (e instanceof WhatsAppError) return { error: `رفض واتساب البيانات: ${e.message}` };
    return { error: "تعذّر الاتصال بواتساب. حاول مرة أخرى." };
  }
  try {
    await connectWhatsApp(user.business.id, { ...p.data, displayName: display });
  } catch (e) {
    if (e instanceof NumberTakenError) return { error: "هذا الرقم مربوط بمحل آخر." };
    if (e instanceof Error && e.message.includes("ENCRYPTION_KEY")) return { error: "الخادم غير مهيأ لحفظ الرموز (ENCRYPTION_KEY)." };
    throw e;
  }
  revalidatePath("/dashboard", "layout");
  return { ok: `تم ربط ${display}.` };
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
