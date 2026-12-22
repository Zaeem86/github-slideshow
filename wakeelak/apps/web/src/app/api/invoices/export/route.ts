import { localDate } from "@wakeelak/agent";
import { getCurrentUser } from "@/lib/auth";
import { exportInvoices } from "@/lib/data/invoices";
import { can } from "@/lib/permissions";

const STATUS: Record<string, string> = { draft: "مسودة", open: "مستحقة", payment_claimed: "ادعاء دفع", paid: "مدفوعة", void: "ملغاة" };
/** نص حر (اسم، وصف، رقم): يُحمى من تنفيذه كمعادلة في Excel (=، +، -، @). الحقول التي نولدها نحن لا تحتاج ذلك. */
const text = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** تصدير كل الفواتير كملف CSV يفتح في Excel بالعربية (UTF-8 مع BOM). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "invoices:manage")) return new Response("forbidden", { status: 403 });
  const tz = user.business.timezone;
  const rows = await exportInvoices(user.business.id);
  const lines = [
    ["رقم الفاتورة", "اسم العميل", "الجوال", "المبلغ", "تاريخ الاستحقاق", "الحالة", "تاريخ الدفع", "الوصف"],
    ...rows.map((r) => [text(r.number), text(r.customer ?? ""), r.phone ?? "", (r.amountMinor / 100).toFixed(2), localDate(r.dueDate, tz), STATUS[r.status] ?? r.status, r.paidAt ? localDate(r.paidAt, tz) : "", text(r.description ?? "")]),
  ].map((r) => r.map(cell).join(","));
  return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="invoices-${localDate(new Date(), tz)}.csv"`, "Cache-Control": "no-store" },
  });
}
