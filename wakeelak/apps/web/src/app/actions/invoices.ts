"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  claimInvoicePayment, createInvoice, ERR_SEP, importInvoices, InvoiceNotFoundError, InvoiceNumberTakenError, mapInvoiceRows,
  markInvoicePaid, parseCsv, rejectInvoiceClaim, upsertCustomer, voidInvoice,
} from "@wakeelak/agent";
import { db } from "@wakeelak/db";
import { userWith } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { publicInvoice, setInvoiceSettings } from "@/lib/data/invoices";
import { tooManyAttempts } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n";
import { invoiceSchema, invoiceSettingsSchema, parseForm, type FormState } from "@/lib/validation";
import { toLocale, translateMsg, translator, type MessageKey } from "@wakeelak/i18n";

const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });
const refresh = (id?: string) => {
  revalidatePath("/dashboard/invoices");
  if (id) revalidatePath(`/dashboard/invoices/${id}`);
  revalidatePath("/dashboard");
};

export async function createInvoiceAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("invoices:manage");
  if (!user) return denied();
  const { t } = await getT();
  const blocked = await planBlocks(user.business.id, "invoices");
  if (blocked) return { error: blocked };
  const p = parseForm(invoiceSchema, form, t);
  if ("error" in p) return { error: p.error };
  try {
    const inv = await db.transaction(async (tx) => {
      const customerId = await upsertCustomer(tx, user.business.id, p.data.customerName, p.data.phone);
      return createInvoice({ businessId: user.business.id, customerId, number: p.data.number, amountMinor: p.data.amount, dueDate: p.data.dueDate, description: p.data.description, payUrl: p.data.payUrl }, tx);
    });
    refresh();
    return { ok: t(p.data.phone ? "inv.created" : "inv.createdNoPhone", { number: inv.number }) };
  } catch (e) {
    if (e instanceof InvoiceNumberTakenError) return { error: t("inv.numberTaken", { number: p.data.number ?? "" }) };
    throw e;
  }
}

export type ImportState = { ok?: string; error?: string; errors?: { line: number; reason: string }[] } | null;

export async function importInvoicesAction(_: ImportState, form: FormData): Promise<ImportState> {
  const user = await userWith("invoices:manage");
  if (!user) return denied();
  const { t } = await getT();
  const blocked = await planBlocks(user.business.id, "invoices");
  if (blocked) return { error: blocked };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: t("imp.pickFile") };
  if (file.size > 900_000) return { error: t("imp.tooBig") };
  if (/\.xlsx?$/i.test(file.name)) return { error: t("imp.notXlsx") };
  const table = parseCsv(await file.text());
  if (table.length > 2001) return { error: t("imp.tooMany") };
  const parsed = mapInvoiceRows(table);
  if (parsed.missingColumns.length) return { error: t("imp.missingCols", { cols: parsed.missingColumns.map((c) => t(c === "empty" ? "csv.empty" : c === "name" ? "csv.name" : c === "amount" ? "csv.amount" : "csv.due")).join(t("common.listSep")) }) };
  const res = await importInvoices(user.business.id, parsed.rows);
  const errors = [...parsed.errors, ...res.skipped].sort((a, b) => a.line - b.line).map((e) => ({ ...e, reason: e.reason.split(ERR_SEP).map((m) => translateMsg(t, m)).join(t("common.listSep")) }));
  refresh();
  if (!res.imported.length) return { error: t("imp.none"), errors };
  return { ok: errors.length ? t("imp.doneWithErrors", { count: res.imported.length, errors: errors.length }) : t("imp.done", { count: res.imported.length }), errors };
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
  if (!user) return denied();
  const { t } = await getT();
  const p = parseForm(invoiceSettingsSchema, form, t);
  if ("error" in p) return { error: p.error };
  await setInvoiceSettings(user.business.id, { paymentInstructions: p.data.paymentInstructions, invoiceRemindersEnabled: form.get("invoiceReminders") === "on" });
  revalidatePath("/dashboard/settings");
  return { ok: t("inv.settingsSaved") };
}

/** From the public invoice page: the customer reports having paid. Answers in the business's customer language. */
export async function publicClaimAction(_: FormState, form: FormData): Promise<FormState> {
  const token = String(form.get("token") ?? "");
  const inv = /^[0-9a-f]{64}$/.test(token) ? await publicInvoice(token) : null;
  const t = translator(toLocale(inv?.locale));
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: t("pub.badLink") };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (tooManyAttempts(`claim:${ip}`, 10, 60 * 60_000)) return { error: t("pub.tooMany") };
  if (!inv) return { error: t("pub.notFound") };
  if (inv.status !== "open") return { ok: t("pub.already") };
  const note = String(form.get("note") ?? "").trim().slice(0, 300);
  try {
    await claimInvoicePayment({ businessId: inv.businessId, id: inv.id, note: note ? t("pub.noteWith", { note }) : t("pub.note") });
  } catch (e) {
    if (e instanceof InvoiceNotFoundError) return { ok: t("pub.already") };
    throw e;
  }
  revalidatePath(`/i/${token}`);
  return { ok: t("pub.thanks", { business: inv.business }) };
}
