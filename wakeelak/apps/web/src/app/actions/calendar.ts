"use server";
import { revalidatePath } from "next/cache";
import { bookAppointment, rescheduleAppointment, setAppointmentStatus, SlotUnavailableError, zonedTime, formatSlotTimes } from "@wakeelak/agent";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { findOrCreateCustomer } from "@/lib/data/calendar";
import { setHours } from "@/lib/data/hours";
import { manualBookingSchema, parseForm, parseHoursForm, type FormState } from "@/lib/validation";

const DENIED: FormState = { error: "لا تملك صلاحية هذا الإجراء." };
const STATUSES = ["pending", "confirmed", "completed", "no_show", "cancelled"] as const;

export async function bookManualAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("calendar:manage");
  if (!user) return DENIED;
  const blocked = await planBlocks(user.business.id, "booking");
  if (blocked) return { error: blocked };
  const p = parseForm(manualBookingSchema, form);
  if ("error" in p) return { error: p.error };
  const tz = user.business.timezone;
  const startsAt = zonedTime(p.data.date, p.data.time, tz);
  try {
    const customerId = await findOrCreateCustomer(user.business.id, p.data.customerName, p.data.phone);
    const appt = await bookAppointment({
      businessId: user.business.id, customerId, serviceId: p.data.serviceId, startsAt, staffId: p.data.staffId,
      source: "staff", notes: p.data.notes, enforceHours: false,
    });
    revalidatePath("/dashboard/calendar");
    revalidatePath("/dashboard");
    return { ok: `حُجز موعد ${p.data.customerName} الساعة ${p.data.time}${appt.staffName ? ` مع ${appt.staffName}` : ""}.` };
  } catch (e) {
    if (e instanceof SlotUnavailableError) {
      const alt = e.alternatives.length ? ` أوقات متاحة قريبة: ${formatSlotTimes(e.alternatives, tz)}` : "";
      return { error: `هذا الوقت محجوز${p.data.staffId ? " لهذا الموظف" : " لكل الموظفين"}.${alt}` };
    }
    throw e;
  }
}

export async function setStatusAction(form: FormData) {
  const user = await userWith("calendar:manage");
  if (!user) return;
  const status = String(form.get("status")) as (typeof STATUSES)[number];
  if (!STATUSES.includes(status)) return;
  await setAppointmentStatus(user.business.id, String(form.get("id") ?? ""), status);
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard");
}

export async function moveAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("calendar:manage");
  if (!user) return DENIED;
  const date = String(form.get("date") ?? ""), time = String(form.get("time") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { error: "اختر التاريخ والوقت" };
  try {
    await rescheduleAppointment({ businessId: user.business.id, id: String(form.get("id") ?? ""), startsAt: zonedTime(date, time, user.business.timezone), enforceHours: false });
  } catch (e) {
    if (e instanceof SlotUnavailableError) return { error: "هذا الوقت محجوز." };
    return { error: "تعذّر نقل الموعد." };
  }
  revalidatePath("/dashboard/calendar");
  return { ok: "نُقل الموعد وأُعيدت جدولة تذكيراته." };
}

export async function saveHoursAction(_: FormState, form: FormData): Promise<FormState> {
  const staffId = String(form.get("staffId") ?? "") || null;
  const user = await userWith(staffId ? "team:manage" : "settings:edit");
  if (!user) return DENIED;
  const p = parseHoursForm(form);
  if ("error" in p) return { error: p.error };
  if (!(await setHours(user.business.id, staffId, p.rows))) return { error: "الموظف غير موجود." };
  revalidatePath("/dashboard/hours");
  revalidatePath("/dashboard", "layout");
  return { ok: staffId && !p.rows.length ? "حُفظ: هذا الموظف لا يستقبل مواعيد." : "حُفظت ساعات العمل." };
}
