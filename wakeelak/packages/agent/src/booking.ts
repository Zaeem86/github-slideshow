import { msg, translator, type Locale } from "@wakeelak/i18n";
/**
 * الحجز: يستخدمه الوكيل (مع التقيد بساعات العمل) واللوحة (حجز يدوي).
 * قيود الاستبعاد في قاعدة البيانات هي الضمان الأخير ضد الحجز المزدوج إذا وصل طلبان معاً.
 */
import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { appointments, businessHours, businesses, calendarBusy, calendarConnections, customers, db, reminders, services, users } from "@wakeelak/db";
import { normalizeArabic } from "@wakeelak/db/arabic";
import { computeSlots, type Slot } from "./availability";
import { addDays, localDate, localTime, zonedTime } from "./time";

export const ACTIVE_STATUSES = ["pending", "confirmed"] as const;
/** قوالب التذكير وتوقيتها قبل الموعد */
export const REMINDER_PLAN = [
  { template: "appointment_24h", beforeMin: 24 * 60 },
  { template: "appointment_2h", beforeMin: 120 },
] as const;

export class SlotUnavailableError extends Error {
  constructor(public alternatives: Slot[] = []) { super("slot unavailable"); }
}
export class BookingNotFoundError extends Error {
  constructor() { super("appointment not found"); }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

function isExclusionViolation(e: unknown): boolean {
  for (let c: unknown = e; c; c = (c as { cause?: unknown }).cause) {
    if ((c as { code?: string }).code === "23P01") return true;
  }
  return false;
}

export async function bookingSetup(businessId: string, ex: Exec = db) {
  const [business] = await ex.select({ id: businesses.id, timezone: businesses.timezone, remindersEnabled: businesses.remindersEnabled })
    .from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!business) return null;
  const hours = await ex.select({ staffId: businessHours.staffId, weekday: businessHours.weekday, opens: businessHours.opens, closes: businessHours.closes })
    .from(businessHours).where(eq(businessHours.businessId, businessId));
  // الموظفون الذين يستقبلون مواعيد = من لهم ساعات خاصة، وما زالوا في المحل
  const staff = await ex.selectDistinct({ id: users.id, name: users.name })
    .from(users).innerJoin(businessHours, eq(businessHours.staffId, users.id))
    .where(eq(users.businessId, businessId)).orderBy(asc(users.name));
  return { business, hours, staff };
}

/** «قص الشعر» = «قص شعر»: توحيد عربي، وإزالة «ال» التعريف، ومسافات مفردة. */
export function serviceKey(name: string): string {
  return normalizeArabic(name).split(/\s+/).filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w)).join(" ");
}

/** يطابق اسم خدمة كتبه العميل أو النموذج مع خدمات المحل النشطة. */
export async function findService(businessId: string, name: string) {
  const list = await db.select().from(services).where(and(eq(services.businessId, businessId), eq(services.active, true))).orderBy(asc(services.name));
  const q = serviceKey(name);
  const norm = list.map((s) => ({ s, n: serviceKey(s.name) }));
  const hit = norm.find((x) => x.n === q) ?? norm.find((x) => q && (x.n.includes(q) || q.includes(x.n)));
  return { service: hit?.s ?? null, all: list };
}

async function busyBetween(ex: Exec, businessId: string, from: Date, to: Date, excludeId?: string) {
  return ex.select({ staffId: appointments.staffId, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments).where(and(
      eq(appointments.businessId, businessId),
      inArray(appointments.status, [...ACTIVE_STATUSES]),
      lt(appointments.startsAt, to), gt(appointments.endsAt, from),
      excludeId ? ne(appointments.id, excludeId) : undefined,
    ));
}

/**
 * Busy times from connected Google or Outlook calendars. A member who takes appointments blocks only their own
 * time; any other member's calendar is the business's and blocks everyone.
 */
async function externalBusy(ex: Exec, businessId: string, from: Date, to: Date, staffIds: string[]) {
  const rows = await ex.select({ userId: calendarConnections.userId, startsAt: calendarBusy.startsAt, endsAt: calendarBusy.endsAt })
    .from(calendarBusy).innerJoin(calendarConnections, eq(calendarConnections.id, calendarBusy.connectionId))
    .where(and(eq(calendarBusy.businessId, businessId), lt(calendarBusy.startsAt, to), gt(calendarBusy.endsAt, from)));
  return rows.map(({ userId, ...r }) => (staffIds.includes(userId) ? { ...r, staffId: userId } : { ...r, staffId: null, everyone: true }));
}

/** الأوقات المتاحة لخدمة في يوم محلي. */
export async function availableSlots(businessId: string, durationMin: number, date: string, now = new Date(), opts: { excludeId?: string; ex?: Exec } = {}) {
  const ex = opts.ex ?? db;
  const setup = await bookingSetup(businessId, ex);
  if (!setup) return [];
  const from = new Date(`${addDays(date, -1)}T00:00:00Z`), to = new Date(`${addDays(date, 2)}T00:00:00Z`);
  const staffIds = setup.staff.map((s) => s.id);
  const busy = [...await busyBetween(ex, businessId, from, to, opts.excludeId), ...await externalBusy(ex, businessId, from, to, staffIds)];
  return computeSlots({ date, tz: setup.business.timezone, durationMin, hours: setup.hours, busy, staffIds, now });
}

/** أقرب أيام فيها أوقات متاحة (للاقتراح حين يكون اليوم المطلوب ممتلئاً). */
export async function nextAvailableDays(businessId: string, durationMin: number, fromDate: string, now = new Date(), days = 14, want = 3) {
  const out: { date: string; slots: Slot[] }[] = [];
  for (let i = 0; i < days && out.length < want; i++) {
    const d = addDays(fromDate, i);
    const slots = await availableSlots(businessId, durationMin, d, now);
    if (slots.length) out.push({ date: d, slots });
  }
  return out;
}

async function scheduleReminders(tx: Tx, businessId: string, appointmentId: string, startsAt: Date, now: Date, enabled: boolean) {
  await tx.delete(reminders).where(and(eq(reminders.targetType, "appointment"), eq(reminders.targetId, appointmentId), eq(reminders.status, "pending")));
  if (!enabled) return;
  const rows = REMINDER_PLAN
    .map((r) => ({ businessId, targetType: "appointment" as const, targetId: appointmentId, template: r.template, sendAt: new Date(startsAt.getTime() - r.beforeMin * 60000) }))
    // لا نرسل تذكيراً فات وقته أو قريباً جداً من وقت الحجز
    .filter((r) => r.sendAt.getTime() > now.getTime() + 10 * 60000);
  if (rows.length) {
    await tx.insert(reminders).values(rows).onConflictDoUpdate({
      target: [reminders.targetType, reminders.targetId, reminders.template],
      set: { sendAt: sql`excluded.send_at`, status: "pending", sentAt: null, note: null },
    });
  }
}

export const REVIEW_TEMPLATE = "review_request";
/** A customer is asked for a review at most once in this many days. */
export const REVIEW_REPEAT_DAYS = 90;

/** When to ask: two hours after the visit, but only between 09:00 and 20:00 local time. */
export function reviewSendAt(endsAt: Date, now: Date, tz: string): Date {
  const at = new Date(Math.max(now.getTime(), endsAt.getTime()) + 2 * 3_600_000);
  const day = localDate(at, tz), time = localTime(at, tz);
  if (time < "09:00") return zonedTime(day, "10:00", tz);
  if (time >= "20:00") return zonedTime(addDays(day, 1), "10:00", tz);
  return at;
}

/** Schedules the review request for a completed appointment, if the business turned them on. */
async function scheduleReviewRequest(tx: Tx, appt: { id: string; businessId: string; endsAt: Date }, now: Date) {
  const [b] = await tx.select({ enabled: businesses.reviewRequestsEnabled, url: businesses.reviewUrl, timezone: businesses.timezone })
    .from(businesses).where(eq(businesses.id, appt.businessId)).limit(1);
  // marking old appointments as done later (tidying up) shouldn't message anyone
  if (!b?.enabled || !b.url || now.getTime() - appt.endsAt.getTime() > 7 * 86_400_000) return;
  await tx.insert(reminders).values({ businessId: appt.businessId, targetType: "appointment", targetId: appt.id, template: REVIEW_TEMPLATE, sendAt: reviewSendAt(appt.endsAt, now, b.timezone) })
    .onConflictDoUpdate({
      target: [reminders.targetType, reminders.targetId, reminders.template],
      set: { sendAt: sql`excluded.send_at`, status: "pending", sentAt: null, note: null },
      setWhere: ne(reminders.status, "sent"),
    });
}

async function cancelReminders(ex: Exec, appointmentId: string, note: string) {
  await ex.update(reminders).set({ status: "cancelled", note })
    .where(and(eq(reminders.targetType, "appointment"), eq(reminders.targetId, appointmentId), eq(reminders.status, "pending")));
}

export type BookInput = {
  businessId: string;
  customerId: string;
  serviceId: string;
  startsAt: Date;
  /** موظف محدد، أو null = أي موظف متاح */
  staffId?: string | null;
  source: "agent" | "staff";
  conversationId?: string | null;
  notes?: string | null;
  /** الوكيل يلتزم بساعات العمل والمهلة؛ الموظف يستطيع الحجز خارجها (لكن بلا تداخل) */
  enforceHours: boolean;
  now?: Date;
};

export async function bookAppointment(input: BookInput) {
  const now = input.now ?? new Date();
  try {
    return await db.transaction(async (tx) => {
      const [service] = await tx.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, input.businessId))).limit(1);
      if (!service) throw new BookingNotFoundError();
      const setup = (await bookingSetup(input.businessId, tx))!;
      const endsAt = new Date(input.startsAt.getTime() + service.durationMin * 60000);
      const staffId = await pickStaff(tx, setup, input, service.durationMin, endsAt, now);

      const [appt] = await tx.insert(appointments).values({
        businessId: input.businessId, customerId: input.customerId, serviceId: service.id, staffId,
        startsAt: input.startsAt, endsAt, status: "confirmed", source: input.source,
        conversationId: input.conversationId ?? null, notes: input.notes ?? null,
      }).returning();
      await scheduleReminders(tx, input.businessId, appt.id, appt.startsAt, now, setup.business.remindersEnabled);
      return { ...appt, serviceName: service.name, staffName: setup.staff.find((s) => s.id === staffId)?.name ?? null };
    });
  } catch (e) {
    // سواء رُفض الوقت عند التحقق أو عند قيد قاعدة البيانات، نقترح أقرب الأوقات المتاحة
    if (isExclusionViolation(e) || (e instanceof SlotUnavailableError && !e.alternatives.length)) {
      throw new SlotUnavailableError(await alternativesFor(input, now));
    }
    throw e;
  }
}

async function pickStaff(tx: Tx, setup: NonNullable<Awaited<ReturnType<typeof bookingSetup>>>, input: Pick<BookInput, "businessId" | "startsAt" | "staffId" | "enforceHours">, durationMin: number, endsAt: Date, now: Date, excludeId?: string): Promise<string | null> {
  const tz = setup.business.timezone;
  if (input.enforceHours) {
    const date = localDate(input.startsAt, tz);
    const slots = await availableSlots(input.businessId, durationMin, date, now, { excludeId, ex: tx });
    const slot = slots.find((s) => s.start.getTime() === input.startsAt.getTime());
    if (!slot) throw new SlotUnavailableError();
    if (input.staffId) {
      if (!slot.staffIds.includes(input.staffId)) throw new SlotUnavailableError();
      return input.staffId;
    }
    return slot.staffIds[0];
  }
  // حجز يدوي: نتحقق فقط من عدم التداخل
  if (!setup.staff.length) return input.staffId ?? null;
  const busy = await busyBetween(tx, input.businessId, input.startsAt, endsAt, excludeId);
  const candidates = input.staffId ? [input.staffId] : setup.staff.map((s) => s.id);
  const free = candidates.find((id) => !busy.some((b) => b.staffId === id));
  if (!free) throw new SlotUnavailableError();
  return free;
}

async function alternativesFor(input: Pick<BookInput, "businessId" | "serviceId" | "startsAt">, now: Date) {
  const [service] = await db.select().from(services).where(eq(services.id, input.serviceId)).limit(1);
  const setup = await bookingSetup(input.businessId);
  if (!service || !setup) return [];
  const slots = await availableSlots(input.businessId, service.durationMin, localDate(input.startsAt, setup.business.timezone), now);
  // الأقرب للوقت المطلوب أولاً
  return slots.sort((a, b) => Math.abs(a.start.getTime() - input.startsAt.getTime()) - Math.abs(b.start.getTime() - input.startsAt.getTime())).slice(0, 4)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** نقل موعد إلى وقت آخر (نفس الخدمة). */
export async function rescheduleAppointment(opts: { businessId: string; id: string; startsAt: Date; durationMin?: number; customerId?: string; staffId?: string | null; enforceHours: boolean; now?: Date }) {
  const now = opts.now ?? new Date();
  try {
    return await db.transaction(async (tx) => {
      const [appt] = await tx.select().from(appointments).where(and(
        eq(appointments.id, opts.id), eq(appointments.businessId, opts.businessId),
        inArray(appointments.status, [...ACTIVE_STATUSES]),
        opts.customerId ? eq(appointments.customerId, opts.customerId) : undefined,
      )).for("update").limit(1);
      if (!appt) throw new BookingNotFoundError();
      const durationMin = opts.durationMin ?? Math.round((appt.endsAt.getTime() - appt.startsAt.getTime()) / 60000);
      const endsAt = new Date(opts.startsAt.getTime() + durationMin * 60000);
      const setup = (await bookingSetup(opts.businessId, tx))!;
      const staffId = await pickStaff(tx, setup, { businessId: opts.businessId, startsAt: opts.startsAt, staffId: opts.staffId === undefined ? appt.staffId : opts.staffId, enforceHours: opts.enforceHours }, durationMin, endsAt, now, appt.id)
        .catch(async (e) => {
          // الموظف نفسه مشغول؟ نجرب أي موظف متاح قبل الرفض
          if (e instanceof SlotUnavailableError && opts.staffId === undefined && appt.staffId) {
            return pickStaff(tx, setup, { businessId: opts.businessId, startsAt: opts.startsAt, staffId: null, enforceHours: opts.enforceHours }, durationMin, endsAt, now, appt.id);
          }
          throw e;
        });
      const [updated] = await tx.update(appointments).set({ startsAt: opts.startsAt, endsAt, staffId }).where(eq(appointments.id, appt.id)).returning();
      await scheduleReminders(tx, opts.businessId, appt.id, opts.startsAt, now, setup.business.remindersEnabled);
      return updated;
    });
  } catch (e) {
    if (isExclusionViolation(e)) throw new SlotUnavailableError();
    throw e;
  }
}

export async function cancelAppointment(opts: { businessId: string; id: string; customerId?: string; note?: string }) {
  return db.transaction(async (tx) => {
    const [appt] = await tx.update(appointments).set({ status: "cancelled" }).where(and(
      eq(appointments.id, opts.id), eq(appointments.businessId, opts.businessId),
      inArray(appointments.status, [...ACTIVE_STATUSES]),
      opts.customerId ? eq(appointments.customerId, opts.customerId) : undefined,
    )).returning();
    if (!appt) throw new BookingNotFoundError();
    await cancelReminders(tx, appt.id, opts.note ?? msg("note.apptCancelled"));
    return appt;
  });
}

/** تغيير الحالة من اللوحة (مؤكد، تم، لم يحضر، ملغي). */
export async function setAppointmentStatus(businessId: string, id: string, status: "pending" | "confirmed" | "completed" | "no_show" | "cancelled", now = new Date()) {
  if (status === "cancelled") return cancelAppointment({ businessId, id, note: msg("note.cancelledByBusiness") }).catch((e) => { if (e instanceof BookingNotFoundError) return null; throw e; });
  return db.transaction(async (tx) => {
    const [appt] = await tx.update(appointments).set({ status }).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId), ne(appointments.status, "cancelled"))).returning();
    if (appt && (status === "completed" || status === "no_show")) await cancelReminders(tx, id, msg("note.apptEnded"));
    if (appt && status === "completed") await scheduleReviewRequest(tx, appt, now);
    if (appt && (status === "pending" || status === "confirmed")) {
      await tx.update(reminders).set({ status: "cancelled", note: msg("note.reviewNotDone") })
        .where(and(eq(reminders.targetType, "appointment"), eq(reminders.targetId, id), eq(reminders.template, REVIEW_TEMPLATE), eq(reminders.status, "pending")));
    }
    return appt ?? null;
  });
}

/** المواعيد القادمة لعميل (للوكيل). */
export async function upcomingForCustomer(businessId: string, customerId: string, now = new Date()) {
  return db.select({
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status,
    service: services.name, staff: users.name,
  }).from(appointments)
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(users, eq(users.id, appointments.staffId))
    .where(and(eq(appointments.businessId, businessId), eq(appointments.customerId, customerId), inArray(appointments.status, [...ACTIVE_STATUSES]), gt(appointments.endsAt, now)))
    .orderBy(asc(appointments.startsAt)).limit(10);
}

/** يحفظ اسم العميل إن كان مجهولاً (زوار الودجت وأرقام واتساب بلا اسم). */
export async function rememberCustomerName(businessId: string, customerId: string, name: string) {
  const n = name.trim().slice(0, 80);
  if (n.length < 2) return;
  await db.update(customers).set({ name: n }).where(and(
    eq(customers.id, customerId), eq(customers.businessId, businessId),
    sql`(${customers.name} is null or ${customers.name} = 'زائر الموقع' or ${customers.name} = ${customers.phone})`,
  ));
}

/** "16:00, 16:15, … and more until 20:30" in the given language (English for tool results). */
export function formatSlotTimes(slots: Slot[], tz: string, locale: Locale = "en", max = 16): string {
  const t = translator(locale);
  const sep = t("common.listSep");
  const times = slots.map((s) => localTime(s.start, tz));
  if (times.length <= max) return times.join(sep);
  return t("agent.moreUntil", { times: times.slice(0, max).join(sep), last: times.at(-1) ?? "" });
}

