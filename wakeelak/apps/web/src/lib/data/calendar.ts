import { and, asc, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { addDays, bookingSetup, zonedTime } from "@wakeelak/agent";
import { remindersFor } from "@wakeelak/channels";
import { appointments, calendarBusy, calendarConnections, customers, db, services, users } from "@wakeelak/db";

export async function dayAppointments(businessId: string, date: string, tz: string) {
  const from = zonedTime(date, "00:00", tz), to = zonedTime(addDays(date, 1), "00:00", tz);
  const rows = await db.select({
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status,
    source: appointments.source, notes: appointments.notes, staffId: appointments.staffId, conversationId: appointments.conversationId,
    customer: customers.name, phone: customers.phone, service: services.name, staff: users.name,
  }).from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(users, eq(users.id, appointments.staffId))
    .where(and(eq(appointments.businessId, businessId), gte(appointments.startsAt, from), lt(appointments.startsAt, to)))
    .orderBy(asc(appointments.startsAt));
  const rem = await remindersFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, reminders: rem.filter((x) => x.targetId === r.id) }));
}

/** عدد المواعيد القائمة لكل يوم في نطاق أيام محلية. */
export async function dayCounts(businessId: string, fromDate: string, days: number, tz: string) {
  const from = zonedTime(fromDate, "00:00", tz), to = zonedTime(addDays(fromDate, days), "00:00", tz);
  const rows = await db.select({
    day: sql<string>`to_char(${appointments.startsAt} at time zone ${tz}, 'YYYY-MM-DD')`,
    n: sql<number>`count(*)::int`,
  }).from(appointments)
    .where(and(eq(appointments.businessId, businessId), inArray(appointments.status, ["pending", "confirmed", "completed"]), gte(appointments.startsAt, from), lt(appointments.startsAt, to)))
    .groupBy(sql`1`);
  return Object.fromEntries(rows.map((r) => [r.day, r.n])) as Record<string, number>;
}

export async function calendarSetup(businessId: string) {
  const setup = await bookingSetup(businessId);
  const svc = await db.select({ id: services.id, name: services.name, durationMin: services.durationMin })
    .from(services).where(and(eq(services.businessId, businessId), eq(services.active, true))).orderBy(asc(services.name));
  return { staff: setup?.staff ?? [], services: svc };
}

/** عميل بنفس الرقم إن وُجد، وإلا عميل جديد. */
export async function findOrCreateCustomer(businessId: string, name: string, phone: string | null) {
  if (phone) {
    const [c] = await db.insert(customers).values({ businessId, name, phone })
      .onConflictDoUpdate({ target: [customers.businessId, customers.phone], set: { name: sql`coalesce(${customers.name}, excluded.name)` } })
      .returning({ id: customers.id });
    return c.id;
  }
  const [c] = await db.insert(customers).values({ businessId, name }).returning({ id: customers.id });
  return c.id;
}

/** The team's connected calendars, without their tokens. */
export async function listCalendarConnections(businessId: string) {
  return db.select({
    id: calendarConnections.id, userId: calendarConnections.userId, name: users.name, provider: calendarConnections.provider,
    account: calendarConnections.account, status: calendarConnections.status, notice: calendarConnections.notice, lastSyncedAt: calendarConnections.lastSyncedAt,
  }).from(calendarConnections).innerJoin(users, eq(users.id, calendarConnections.userId))
    .where(eq(calendarConnections.businessId, businessId)).orderBy(asc(users.name));
}

export async function calendarConnection(businessId: string, by: { id: string } | { userId: string }) {
  if ("id" in by && !/^[0-9a-f-]{36}$/.test(by.id)) return null;
  const [c] = await db.select({ id: calendarConnections.id, userId: calendarConnections.userId }).from(calendarConnections)
    .where(and(eq(calendarConnections.businessId, businessId), "id" in by ? eq(calendarConnections.id, by.id) : eq(calendarConnections.userId, by.userId))).limit(1);
  return c ?? null;
}

/** Times taken by connected calendars on a local day, for the calendar page. */
export async function dayBusy(businessId: string, date: string, tz: string) {
  const from = zonedTime(date, "00:00", tz), to = zonedTime(addDays(date, 1), "00:00", tz);
  return db.select({ userId: calendarConnections.userId, name: users.name, startsAt: calendarBusy.startsAt, endsAt: calendarBusy.endsAt })
    .from(calendarBusy)
    .innerJoin(calendarConnections, eq(calendarConnections.id, calendarBusy.connectionId))
    .innerJoin(users, eq(users.id, calendarConnections.userId))
    .where(and(eq(calendarBusy.businessId, businessId), lt(calendarBusy.startsAt, to), gt(calendarBusy.endsAt, from)))
    .orderBy(asc(calendarBusy.startsAt));
}
