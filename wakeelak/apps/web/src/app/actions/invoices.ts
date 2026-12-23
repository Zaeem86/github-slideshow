"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  claimInvoicePayment, createInvoice, importInvoices, InvoiceNotFoundError, InvoiceNumberTakenError, mapInvoiceRows,
  markInvoicePaid, parseCsv, rejectInvoiceClaim, upsertCustomer, voidInvoice,
} from "@wakeelak/agent";
import { db } from "@wakeelak/db";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { publicInvoice, setInvoiceSettings } from "@/lib/data/invoices";
import { tooManyAttempts } from "@/lib/rate-limit";
import { invoiceSchema, invoiceSettingsSchema, parseForm, type FormState } from "@/lib/validation";

const DENIED: FormState = { error: "لا تملك صلاحية هذا الإجراء." };
const refresh = (id?: string) => {
  revalidatePath("/dashboard/invoices");
  if (id) revalidatePath(`/dashboard/invoices/${id}`);
  revalidatePath("/dashboard");
};

export async function createInvoiceAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("invoices:manage");
  if (!user) return DENIED;
  const blocked = await planBlocks(user.business.id, "invoices");
  if (blocked) return { error: blocked };
  const p = parseForm(invoiceSchema, form);
  if ("error" in p) return { error: p.error };
  try {
    const inv = await db.transaction(async (tx) => {
      const customerId = await upsertCustomer(tx, user.business.id, p.data.customerName, p.data.phone);
      return createInvoice({ businessId: user.business.id, customerId, number: p.data.number, amountMinor: p.data.amount, dueDate: p.data.dueDate, description: p.data.description, payUrl: p.data.payUrl }, tx);
    });
    refresh();
    return { ok: `أُنشئت الفاتورة رقم ${inv.number}${p.data.phone ? "، وجُدولت تذكيراتها" : " (بلا جوال: لن تُرسل تذكيرات)"}.` };
  } catch (e) {
    if (e instanceof InvoiceNumberTakenError) return { error: `رقم الفاتورة ${p.data.number} مستخدم من قبل.` };
    throw e;
  }
}

export type ImportState = { ok?: string; error?: string; errors?: { line: number; reason: string }[] } | null;

export async function importInvoicesAction(_: ImportState, form: FormData): Promise<ImportState> {
  const user = await userWith("invoices:manage");
  if (!user) return DENIED;
  const blocked = await planBlocks(user.business.id, "invoices");
  if (blocked) return { error: blocked };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "اختر ملف CSV." };
  if (file.size > 900_000) return { error: "الملف أكبر من 900 كيلوبايت. قسّمه إلى ملفات أصغر." };
  if (/\.xlsx?$/i.test(file.name)) return { error: "احفظ الملف من Excel بصيغة «CSV UTF-8» ثم ارفعه." };
  const table = parseCsv(await file.text());
  if (table.length > 2001) return { error: "الحد 2000 فاتورة في الملف الواحد." };
  const parsed = mapInvoiceRows(table);
  if (parsed.missingColumns.length) return { error: `أعمدة ناقصة: ${parsed.missingColumns.join("، ")}. حمّل النموذج لترى العناوين المطلوبة.` };
  const res = await importInvoices(user.business.id, parsed.rows);
  const errors = [...parsed.errors, ...res.skipped].sort((a, b) => a.line - b.line);
  refresh();
  if (!res.imported.length) return { error: "لم تُستورد أي فاتورة.", errors };
  return { ok: `استُوردت ${res.imported.length} فاتورة${errors.length ? `، وتُرك ${errors.length} سطر فيه أخطاء` : ""}.`, errors };
}

async function act(form: FormData, fn: (businessId: string, id: string) => Promise<unknown>) {
  const user = await userWith("invoices:manage");
  if (!user) return;
  const id = String(form.get("id") ?? "");
  try { await fn(user.business.id, id); } catch (e) { if (!(e instanceof InvoiceNotFoundError)) throw e; }
  refresh(id);
}

export async function markPaidAction(form: FormData) { await act(form, (b, id) => markInvoicePaid(b, id)); }
export async function rejectClaimAction(form: FormData) { await act(form, (b, id) => rejectInvoiceClaim(b, id)); }
export async function voidInvoiceAction(form: FormData) { await act(form, (b, id) => voidInvoice(b, id)); }

export async function saveInvoiceSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("settings:edit");
  if (!user) return DENIED;
  const p = parseForm(invoiceSettingsSchema, form);
  if ("error" in p) return { error: p.error };
  await setInvoiceSettings(user.business.id, { paymentInstructions: p.data.paymentInstructions, invoiceRemindersEnabled: form.get("invoiceReminders") === "on" });
  revalidatePath("/dashboard/settings");
  return { ok: "حُفظت إعدادات الفواتير." };
}

/** من صفحة الفاتورة العامة: العميل يبلغ أنه حوّل المبلغ. */
export async function publicClaimAction(_: FormState, form: FormData): Promise<FormState> {
  const token = String(form.get("token") ?? "");
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: "رابط غير صحيح." };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (tooManyAttempts(`claim:${ip}`, 10, 60 * 60_000)) return { error: "محاولات كثيرة. حاول لاحقاً." };
  const inv = await publicInvoice(token);
  if (!inv) return { error: "الفاتورة غير موجودة." };
  if (inv.status !== "open") return { ok: "تم تسجيل ذلك من قبل." };
  const note = String(form.get("note") ?? "").trim().slice(0, 300);
  try {
    await claimInvoicePayment({ businessId: inv.businessId, id: inv.id, note: note ? `من صفحة الفاتورة: ${note}` : "من صفحة الفاتورة" });
  } catch (e) {
    if (e instanceof InvoiceNotFoundError) return { ok: "تم تسجيل ذلك من قبل." };
    throw e;
  }
  revalidatePath(`/i/${token}`);
  return { ok: `شكراً لك. أبلغنا ${inv.business} وسيتحقق من وصول المبلغ.` };
}
