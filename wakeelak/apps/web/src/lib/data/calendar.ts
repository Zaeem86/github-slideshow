import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { addDays, bookingSetup, zonedTime } from "@wakeelak/agent";
import { remindersFor } from "@wakeelak/channels";
import { appointments, customers, db, services, users } from "@wakeelak/db";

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
