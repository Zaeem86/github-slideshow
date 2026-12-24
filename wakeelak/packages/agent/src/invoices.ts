import { msg } from "@wakeelak/i18n";
/**
 * الفواتير: الإنشاء والترقيم، الدفع وادعاء الدفع، وجدول التذكيرات المتدرج.
 *
 * تاريخ الاستحقاق يوم محلي؛ يُخزّن كآخر لحظة في ذلك اليوم بتوقيت المحل، فلا تُعدّ الفاتورة
 * متأخرة إلا بعد انتهاء يوم استحقاقها.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { businesses, customers, db, invoices, reminders, type Invoice } from "@wakeelak/db";
import { addDays, localDate, zonedTime } from "./time";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

/** الجدول: قبل 7 أيام، قبل 3، يوم الاستحقاق، بعد 3 (كلها 10 صباحاً)، وبعد 7 يتوقف الوكيل ويُنبَّه المالك. */
export const INVOICE_REMINDER_PLAN = [
  { template: "invoice_before_7d", day: -7 },
  { template: "invoice_before_3d", day: -3 },
  { template: "invoice_due", day: 0 },
  { template: "invoice_overdue_3d", day: 3 },
  { template: "invoice_escalate", day: 7 },
] as const;
export const INVOICE_SEND_TIME = "10:00";
export const OPEN_INVOICE_STATUSES = ["open", "payment_claimed"] as const;

export class InvoiceNumberTakenError extends Error {}
export class InvoiceNotFoundError extends Error {}

/** «2026-12-30» ← آخر لحظة من ذلك اليوم بتوقيت المحل */
export function dueDateFor(date: string, tz: string): Date {
  return new Date(zonedTime(addDays(date, 1), "00:00", tz).getTime() - 1);
}

export function invoiceUrl(token: string): string {
  return `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/i/${token}`;
}

function isUniqueViolation(e: unknown): boolean {
  for (let c: unknown = e; c; c = (c as { cause?: unknown }).cause) if ((c as { code?: string }).code === "23505") return true;
  return false;
}

async function settings(ex: Exec, businessId: string) {
  const [b] = await ex.select({ timezone: businesses.timezone, enabled: businesses.invoiceRemindersEnabled }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return b;
}

/** الرقم التالي: أكبر رقم فاتورة رقمي + 1 (يبدأ من 1001). */
async function nextNumber(ex: Exec, businessId: string): Promise<string> {
  const [r] = await ex.select({ n: sql<string | null>`max(${invoices.number}::bigint)` })
    .from(invoices).where(and(eq(invoices.businessId, businessId), sql`${invoices.number} ~ '^[0-9]{1,15}$'`));
  return String(r?.n ? Number(r.n) + 1 : 1001);
}

export async function scheduleInvoiceReminders(ex: Exec, inv: Pick<Invoice, "id" | "businessId" | "dueDate">, tz: string, enabled: boolean, now: Date) {
  await ex.delete(reminders).where(and(eq(reminders.targetType, "invoice"), eq(reminders.targetId, inv.id), eq(reminders.status, "pending")));
  if (!enabled) return;
  const dueDay = localDate(inv.dueDate, tz);
  const rows = INVOICE_REMINDER_PLAN
    .map((p) => ({ businessId: inv.businessId, targetType: "invoice" as const, targetId: inv.id, template: p.template, sendAt: zonedTime(addDays(dueDay, p.day), INVOICE_SEND_TIME, tz) }))
    .filter((r) => r.sendAt.getTime() > now.getTime() + 10 * 60000);
  if (rows.length) {
    await ex.insert(reminders).values(rows).onConflictDoUpdate({
      target: [reminders.targetType, reminders.targetId, reminders.template],
      set: { sendAt: sql`excluded.send_at`, status: "pending", sentAt: null, note: null },
    });
  }
}

async function cancelInvoiceReminders(ex: Exec, invoiceId: string, note: string) {
  await ex.update(reminders).set({ status: "cancelled", note })
    .where(and(eq(reminders.targetType, "invoice"), eq(reminders.targetId, invoiceId), eq(reminders.status, "pending")));
}

export type NewInvoice = {
  businessId: string;
  customerId: string;
  number?: string | null;
  amountMinor: number;
  /** YYYY-MM-DD بتوقيت المحل */
  dueDate: string;
  description?: string | null;
  payUrl?: string | null;
  source?: "manual" | "import";
  now?: Date;
};

export async function createInvoice(input: NewInvoice, ex?: Tx): Promise<Invoice> {
  const run = async (tx: Tx) => {
    const s = await settings(tx, input.businessId);
    if (!s) throw new InvoiceNotFoundError();
    const number = input.number?.trim() || (await nextNumber(tx, input.businessId));
    const [inv] = await tx.insert(invoices).values({
      businessId: input.businessId, customerId: input.customerId, number, amountMinor: input.amountMinor,
      dueDate: dueDateFor(input.dueDate, s.timezone), description: input.description ?? null, payUrl: input.payUrl ?? null,
      source: input.source ?? "manual", status: "open",
    }).returning();
    await scheduleInvoiceReminders(tx, inv, s.timezone, s.enabled, input.now ?? new Date());
    return inv;
  };
  try {
    return ex ? await run(ex) : await db.transaction(run);
  } catch (e) {
    if (isUniqueViolation(e)) throw new InvoiceNumberTakenError();
    throw e;
  }
}

async function transition(businessId: string, id: string, from: readonly Invoice["status"][], set: Partial<typeof invoices.$inferInsert>, after: (tx: Tx, inv: Invoice) => Promise<void>, customerId?: string) {
  return db.transaction(async (tx) => {
    const [inv] = await tx.update(invoices).set(set).where(and(
      eq(invoices.id, id), eq(invoices.businessId, businessId), inArray(invoices.status, [...from]),
      customerId ? eq(invoices.customerId, customerId) : undefined,
    )).returning();
    if (!inv) throw new InvoiceNotFoundError();
    await after(tx, inv);
    return inv;
  });
}

/** تأكيد الدفع (من المالك، أو تأكيد ادعاء العميل). */
export function markInvoicePaid(businessId: string, id: string, now = new Date()) {
  return transition(businessId, id, OPEN_INVOICE_STATUSES, { status: "paid", paidAt: now }, (tx, inv) => cancelInvoiceReminders(tx, inv.id, msg("note.invoicePaid")));
}

/** العميل يقول إنه دفع: توقف التذكيرات حتى يؤكد المالك أو يرفض. */
export function claimInvoicePayment(o: { businessId: string; id: string; note?: string | null; customerId?: string; now?: Date }) {
  return transition(o.businessId, o.id, ["open"], { status: "payment_claimed", claimedAt: o.now ?? new Date(), claimNote: o.note?.slice(0, 500) ?? null },
    (tx, inv) => cancelInvoiceReminders(tx, inv.id, msg("note.paymentClaimed")), o.customerId);
}

/** المالك لم يجد المبلغ: تعود الفاتورة مفتوحة وتُستأنف التذكيرات القادمة. */
export function rejectInvoiceClaim(businessId: string, id: string, now = new Date()) {
  return transition(businessId, id, ["payment_claimed"], { status: "open", claimedAt: null }, async (tx, inv) => {
    const s = await settings(tx, businessId);
    await scheduleInvoiceReminders(tx, inv, s.timezone, s.enabled, now);
  });
}

export function voidInvoice(businessId: string, id: string) {
  return transition(businessId, id, OPEN_INVOICE_STATUSES, { status: "void" }, (tx, inv) => cancelInvoiceReminders(tx, inv.id, msg("note.invoiceVoid")));
}

/** الفواتير غير المدفوعة لعميل (للوكيل). */
export function customerOpenInvoices(businessId: string, customerId: string) {
  return db.select().from(invoices)
    .where(and(eq(invoices.businessId, businessId), eq(invoices.customerId, customerId), inArray(invoices.status, [...OPEN_INVOICE_STATUSES])))
    .orderBy(asc(invoices.dueDate)).limit(20);
}

export async function findCustomerInvoice(businessId: string, customerId: string, number: string) {
  const n = number.replace(/^#/, "").trim();
  const [inv] = await db.select().from(invoices)
    .where(and(eq(invoices.businessId, businessId), eq(invoices.customerId, customerId), eq(invoices.number, n)))
    .orderBy(desc(invoices.createdAt)).limit(1);
  return inv ?? null;
}

/** عميل بنفس الرقم إن وُجد، وإلا جديد. */
export async function upsertCustomer(ex: Exec, businessId: string, name: string, phone: string | null) {
  if (phone) {
    const [c] = await ex.insert(customers).values({ businessId, name, phone })
      .onConflictDoUpdate({ target: [customers.businessId, customers.phone], set: { name: sql`coalesce(${customers.name}, excluded.name)` } })
      .returning({ id: customers.id });
    return c.id;
  }
  const [c] = await ex.insert(customers).values({ businessId, name }).returning({ id: customers.id });
  return c.id;
}

export type ImportRow = { line: number; number: string | null; name: string; phone: string | null; amountMinor: number; dueDate: string; description: string | null; payUrl: string | null };

/** استيراد صفوف صحيحة. كل صف في معاملة مستقلة: فشل صف لا يلغي البقية. */
export async function importInvoices(businessId: string, rows: ImportRow[], now = new Date()) {
  const imported: { line: number; number: string }[] = [];
  const skipped: { line: number; reason: string }[] = [];
  for (const r of rows) {
    try {
      const inv = await db.transaction(async (tx) => {
        const customerId = await upsertCustomer(tx, businessId, r.name, r.phone);
        return createInvoice({ businessId, customerId, number: r.number, amountMinor: r.amountMinor, dueDate: r.dueDate, description: r.description, payUrl: r.payUrl, source: "import", now }, tx);
      });
      imported.push({ line: r.line, number: inv.number });
    } catch (e) {
      if (e instanceof InvoiceNumberTakenError || isUniqueViolation(e)) skipped.push({ line: r.line, reason: msg("inv.numberTaken", { number: r.number ?? "" }) });
      else throw e;
    }
  }
  return { imported, skipped };
}
