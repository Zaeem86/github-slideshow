import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import { remindersFor } from "@wakeelak/channels";
import { businesses, customers, db, invoices } from "@wakeelak/db";

export type InvoiceFilter = "open" | "overdue" | "claimed" | "escalated" | "paid" | "all";

const FILTERS: (now: Date) => Record<InvoiceFilter, SQL | undefined> = (now) => ({
  open: inArray(invoices.status, ["open", "payment_claimed"]),
  overdue: and(eq(invoices.status, "open"), lt(invoices.dueDate, now)),
  claimed: eq(invoices.status, "payment_claimed"),
  escalated: and(eq(invoices.status, "open"), isNotNull(invoices.escalatedAt)),
  paid: eq(invoices.status, "paid"),
  all: undefined,
});

export async function listInvoices(businessId: string, filter: InvoiceFilter, now = new Date()) {
  return db.select({
    id: invoices.id, number: invoices.number, amountMinor: invoices.amountMinor, dueDate: invoices.dueDate, status: invoices.status,
    escalatedAt: invoices.escalatedAt, claimedAt: invoices.claimedAt, paidAt: invoices.paidAt, description: invoices.description,
    customer: customers.name, phone: customers.phone,
  }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.businessId, businessId), FILTERS(now)[filter]))
    .orderBy(filter === "paid" ? desc(invoices.paidAt) : asc(invoices.dueDate)).limit(300);
}

export async function invoiceTotals(businessId: string, tz: string, now = new Date()) {
  const [r] = await db.select({
    outstanding: sql<number>`coalesce(sum(${invoices.amountMinor}) filter (where ${invoices.status} in ('open','payment_claimed')), 0)::bigint`,
    openCount: sql<number>`count(*) filter (where ${invoices.status} in ('open','payment_claimed'))::int`,
    overdue: sql<number>`coalesce(sum(${invoices.amountMinor}) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${now}), 0)::bigint`,
    overdueCount: sql<number>`count(*) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${now})::int`,
    claimedCount: sql<number>`count(*) filter (where ${invoices.status} = 'payment_claimed')::int`,
    escalatedCount: sql<number>`count(*) filter (where ${invoices.status} = 'open' and ${invoices.escalatedAt} is not null)::int`,
    paidMonth: sql<number>`coalesce(sum(${invoices.amountMinor}) filter (where ${invoices.status} = 'paid' and date_trunc('month', ${invoices.paidAt} at time zone ${tz}) = date_trunc('month', ${now}::timestamptz at time zone ${tz})), 0)::bigint`,
  }).from(invoices).where(eq(invoices.businessId, businessId));
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof r, number>;
}

/** تقرير المتأخرات: لكل عميل مجموع ما تأخر وأقدم تاريخ استحقاق. */
export async function overdueByCustomer(businessId: string, now = new Date()) {
  return db.select({
    customerId: customers.id, customer: customers.name, phone: customers.phone,
    total: sql<number>`sum(${invoices.amountMinor})::bigint`.mapWith(Number),
    count: sql<number>`count(*)::int`,
    oldest: sql<Date>`min(${invoices.dueDate})`.mapWith((v) => new Date(v)),
  }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.businessId, businessId), eq(invoices.status, "open"), lt(invoices.dueDate, now)))
    .groupBy(customers.id).orderBy(sql`min(${invoices.dueDate})`).limit(100);
}

export async function getInvoice(businessId: string, id: string) {
  const [row] = await db.select({ inv: invoices, customer: customers.name, phone: customers.phone, optOut: customers.optOut, customerId: customers.id })
    .from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.businessId, businessId), eq(invoices.id, id))).limit(1);
  if (!row) return null;
  return { ...row, reminders: await remindersFor([id], "invoice") };
}

/** صفحة الفاتورة العامة: بالرمز فقط، دون بيانات العميل الحساسة. */
export async function publicInvoice(token: string) {
  const [row] = await db.select({
    id: invoices.id, businessId: invoices.businessId, number: invoices.number, amountMinor: invoices.amountMinor, dueDate: invoices.dueDate,
    status: invoices.status, description: invoices.description, payUrl: invoices.payUrl, claimedAt: invoices.claimedAt, paidAt: invoices.paidAt,
    customer: customers.name, business: businesses.name, currency: businesses.currency, timezone: businesses.timezone, locale: businesses.locale,
    paymentInstructions: businesses.paymentInstructions, businessPhone: businesses.phone,
  }).from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(businesses, eq(businesses.id, invoices.businessId))
    .where(eq(invoices.publicToken, token)).limit(1);
  return row ?? null;
}

export async function exportInvoices(businessId: string, from?: Date) {
  return db.select({
    number: invoices.number, customer: customers.name, phone: customers.phone, amountMinor: invoices.amountMinor,
    dueDate: invoices.dueDate, status: invoices.status, paidAt: invoices.paidAt, description: invoices.description, source: invoices.source,
  }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.businessId, businessId), from ? gte(invoices.createdAt, from) : undefined))
    .orderBy(asc(invoices.dueDate));
}

export async function setInvoiceSettings(businessId: string, v: { paymentInstructions: string | null; invoiceRemindersEnabled?: boolean }) {
  await db.update(businesses).set(v).where(eq(businesses.id, businessId));
}
