/**
 * Reads an invoice CSV (from Excel: "Save as → CSV UTF-8").
 * Understands Finnish, Swedish, English or Arabic headers, comma or semicolon separators (Finnish Excel uses ";"),
 * decimal commas, Arabic digits and several date formats.
 * Row errors are message keys (see @wakeelak/i18n msg()), several joined by ERR_SEP.
 */
import { msg } from "@wakeelak/i18n";
import type { ImportRow } from "./invoices";

export const ERR_SEP = "||";
import { isValidDate } from "./time";

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const HEADERS: Record<keyof Omit<ImportRow, "line" | "amountMinor" | "dueDate"> | "amount" | "due", string[]> = {
  number: ["رقم الفاتورة", "رقم", "الرقم", "number", "invoice", "invoice number", "invoice_number", "no",
    "laskun numero", "laskunumero", "lasku", "numero", "fakturanummer", "faktura", "nummer"],
  name: ["اسم العميل", "العميل", "الاسم", "name", "customer", "customer name",
    "asiakkaan nimi", "asiakas", "nimi", "kundens namn", "kund", "namn"],
  phone: ["الجوال", "الهاتف", "رقم الجوال", "جوال", "phone", "mobile", "whatsapp",
    "puhelin", "puhelinnumero", "matkapuhelin", "telefon", "telefonnummer", "mobil", "mobilnummer"],
  amount: ["المبلغ", "القيمة", "الإجمالي", "amount", "total",
    "summa", "määrä", "yhteensä", "belopp", "summa totalt", "totalt"],
  due: ["تاريخ الاستحقاق", "الاستحقاق", "التاريخ", "due", "due date", "due_date", "date",
    "eräpäivä", "erapaiva", "päivämäärä", "förfallodag", "förfallodatum", "datum"],
  description: ["الوصف", "البيان", "ملاحظات", "description", "notes",
    "kuvaus", "selite", "lisätiedot", "beskrivning", "anteckningar"],
  payUrl: ["رابط الدفع", "الرابط", "pay url", "pay_url", "payment link", "link",
    "maksulinkki", "linkki", "betalningslänk", "länk"],
};

const AR_DIGITS: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
const latin = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => AR_DIGITS[d]);

/** "1,200.50", "1 200,50 €", "١٬٢٠٠٫٥" or "1200 ر.س" → 120050 (minor units) */
export function parseAmount(raw: string): number | null {
  // spaces (incl. no-break) group thousands in Finnish/Swedish: "1 200,50"
  const t = latin(raw).replace(/٬/g, ",").replace(/٫/g, ".").replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, "$1");
  // first number only, so the dot in "ر.س" is not read as a decimal point
  const m = t.match(/(-?)(\d[\d.,]*\d|\d)/);
  if (!m || m[1] === "-") return null;
  let s = m[2];
  // "1.200,50" (European) → "1200.50"
  if (/,\d{1,2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  s = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100);
  return v > 0 && v < 1e12 ? v : null;
}

/** YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD.MM.YYYY (Finnish) or an Excel serial date → YYYY-MM-DD */
export function parseDate(raw: string): string | null {
  const s = latin(raw).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return norm(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return norm(m[3], m[2], m[1]);
  if (/^\d{5}$/.test(s)) { // Excel serial number (days since 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
function norm(y: string, mo: string, d: string) {
  const v = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isValidDate(v) ? v : null;
}

/** "+358 40…", "00358…" or "35840…" (Excel drops the +) → "+35840…". A local number (040…) is an error. */
export function parsePhone(raw: string): { phone: string | null } | { error: string } {
  const s = latin(raw).replace(/[\s()-]/g, "");
  if (!s) return { phone: null };
  if (!/^\+?\d+$/.test(s)) return { error: msg("csv.badPhone") };
  const d = s.replace(/^\+/, "").replace(/^00/, "");
  if (s.startsWith("0") && !s.startsWith("00")) return { error: msg("csv.needCountryCode") };
  if (d.length < 8 || d.length > 15) return { error: msg("csv.badPhone") };
  return { phone: `+${d}` };
}

/** missingColumns holds column ids: "name" | "amount" | "due", or "empty" for an empty file. */
export type ParsedImport = { rows: ImportRow[]; errors: { line: number; reason: string }[]; missingColumns: string[] };

export function mapInvoiceRows(table: string[][]): ParsedImport {
  if (!table.length) return { rows: [], errors: [], missingColumns: ["empty"] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (k: keyof typeof HEADERS) => header.findIndex((h) => HEADERS[k].includes(h));
  const idx = { number: col("number"), name: col("name"), phone: col("phone"), amount: col("amount"), due: col("due"), description: col("description"), payUrl: col("payUrl") };
  const missingColumns = [idx.name < 0 && "name", idx.amount < 0 && "amount", idx.due < 0 && "due"].filter(Boolean) as string[];
  if (missingColumns.length) return { rows: [], errors: [], missingColumns };

  const rows: ImportRow[] = [];
  const errors: { line: number; reason: string }[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (j: number) => (j >= 0 ? (r[j] ?? "").trim() : "");
    const name = get(idx.name);
    const amountMinor = parseAmount(get(idx.amount));
    const dueDate = parseDate(get(idx.due));
    const phone = parsePhone(get(idx.phone));
    const number = get(idx.number).replace(/^#/, "") || null;
    const payUrl = get(idx.payUrl) || null;
    const problems = [
      name.length < 2 && msg("csv.noName"),
      amountMinor === null && msg("v.amountInvalid"),
      dueDate === null && msg("csv.badDate"),
      "error" in phone && phone.error,
      payUrl && !/^https:\/\//.test(payUrl) && msg("v.payUrl"),
      number && seen.has(number) && msg("csv.duplicate", { number }),
      number && number.length > 40 && msg("v.invoiceNumberLong"),
    ].filter(Boolean) as string[];
    if (number) seen.add(number);
    if (problems.length) { errors.push({ line, reason: problems.join(ERR_SEP) }); return; }
    rows.push({ line, number, name: name.slice(0, 80), phone: "phone" in phone ? phone.phone : null, amountMinor: amountMinor!, dueDate: dueDate!, description: get(idx.description).slice(0, 500) || null, payUrl });
  });
  return { rows, errors, missingColumns: [] };
}
