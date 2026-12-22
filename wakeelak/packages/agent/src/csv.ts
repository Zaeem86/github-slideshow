/**
 * قراءة ملف CSV للفواتير (من Excel: «حفظ باسم ← CSV UTF-8»).
 * يفهم العناوين بالعربية أو الإنجليزية، الفاصلة أو الفاصلة المنقوطة، الأرقام العربية، وعدة صيغ للتاريخ.
 */
import type { ImportRow } from "./invoices";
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
  number: ["رقم الفاتورة", "رقم", "الرقم", "number", "invoice", "invoice number", "invoice_number", "no"],
  name: ["اسم العميل", "العميل", "الاسم", "name", "customer", "customer name"],
  phone: ["الجوال", "الهاتف", "رقم الجوال", "جوال", "phone", "mobile", "whatsapp"],
  amount: ["المبلغ", "القيمة", "الإجمالي", "amount", "total"],
  due: ["تاريخ الاستحقاق", "الاستحقاق", "التاريخ", "due", "due date", "due_date", "date"],
  description: ["الوصف", "البيان", "ملاحظات", "description", "notes"],
  payUrl: ["رابط الدفع", "الرابط", "pay url", "pay_url", "payment link", "link"],
};

const AR_DIGITS: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
const latin = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => AR_DIGITS[d]);

/** «1,200.50» أو «١٬٢٠٠٫٥» أو «1200 ر.س» ← 120050 (بالمئات) */
export function parseAmount(raw: string): number | null {
  const t = latin(raw).replace(/٬/g, ",").replace(/٫/g, ".");
  // أول رقم في النص فقط، حتى لا تُقرأ نقطة «ر.س» كفاصلة عشرية
  const m = t.match(/(-?)(\d[\d.,]*\d|\d)/);
  if (!m || m[1] === "-") return null;
  let s = m[2];
  // «1.200,50» (أوروبي) ← «1200.50»
  if (/,\d{1,2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  s = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100);
  return v > 0 && v < 1e12 ? v : null;
}

/** YYYY-MM-DD أو YYYY/MM/DD أو DD/MM/YYYY أو رقم تاريخ Excel ← YYYY-MM-DD */
export function parseDate(raw: string): string | null {
  const s = latin(raw).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return norm(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return norm(m[3], m[2], m[1]);
  if (/^\d{5}$/.test(s)) { // رقم تسلسلي من Excel (الأيام منذ 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
function norm(y: string, mo: string, d: string) {
  const v = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isValidDate(v) ? v : null;
}

/** «+966 50…» أو «00966…» أو «9665…» (Excel يحذف +) ← «+9665…». الرقم المحلي (05…) خطأ. */
export function parsePhone(raw: string): { phone: string | null } | { error: string } {
  const s = latin(raw).replace(/[\s()-]/g, "");
  if (!s) return { phone: null };
  if (!/^\+?\d+$/.test(s)) return { error: "رقم الجوال غير صحيح" };
  const d = s.replace(/^\+/, "").replace(/^00/, "");
  if (s.startsWith("0") && !s.startsWith("00")) return { error: "الجوال يحتاج رمز الدولة (مثل 9665…)" };
  if (d.length < 8 || d.length > 15) return { error: "رقم الجوال غير صحيح" };
  return { phone: `+${d}` };
}

export type ParsedImport = { rows: ImportRow[]; errors: { line: number; reason: string }[]; missingColumns: string[] };

export function mapInvoiceRows(table: string[][]): ParsedImport {
  if (!table.length) return { rows: [], errors: [], missingColumns: ["الملف فارغ"] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (k: keyof typeof HEADERS) => header.findIndex((h) => HEADERS[k].includes(h));
  const idx = { number: col("number"), name: col("name"), phone: col("phone"), amount: col("amount"), due: col("due"), description: col("description"), payUrl: col("payUrl") };
  const missingColumns = [idx.name < 0 && "اسم العميل", idx.amount < 0 && "المبلغ", idx.due < 0 && "تاريخ الاستحقاق"].filter(Boolean) as string[];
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
      name.length < 2 && "اسم العميل ناقص",
      amountMinor === null && "المبلغ غير صحيح",
      dueDate === null && "التاريخ غير مفهوم (استخدم 2026-12-31 أو 31/12/2026)",
      "error" in phone && phone.error,
      payUrl && !/^https:\/\//.test(payUrl) && "رابط الدفع يجب أن يبدأ بـ https://",
      number && seen.has(number) && `الرقم ${number} مكرر في الملف`,
      number && number.length > 40 && "رقم الفاتورة طويل جداً",
    ].filter(Boolean) as string[];
    if (number) seen.add(number);
    if (problems.length) { errors.push({ line, reason: problems.join("، ") }); return; }
    rows.push({ line, number, name: name.slice(0, 80), phone: "phone" in phone ? phone.phone : null, amountMinor: amountMinor!, dueDate: dueDate!, description: get(idx.description).slice(0, 500) || null, payUrl });
  });
  return { rows, errors, missingColumns: [] };
}
