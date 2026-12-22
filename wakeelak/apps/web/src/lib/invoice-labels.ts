export function invoiceState(i: { status: string; dueDate: Date; escalatedAt?: Date | null }, now = new Date()): [string, string] {
  if (i.status === "paid") return ["مدفوعة", "ok"];
  if (i.status === "void") return ["ملغاة", "mute"];
  if (i.status === "payment_claimed") return ["ادعاء دفع", "warn"];
  if (i.escalatedAt) return ["تحتاج متابعتك", "bad"];
  if (i.dueDate < now) return ["متأخرة", "bad"];
  return ["مستحقة", "co"];
}

export function daysLate(due: Date, now = new Date()): number {
  return Math.floor((now.getTime() - due.getTime()) / 86_400_000) + 1;
}

export const INVOICE_REMINDER_LABEL: Record<string, string> = {
  invoice_before_7d: "قبل 7 أيام", invoice_before_3d: "قبل 3 أيام", invoice_due: "يوم الاستحقاق",
  invoice_overdue_3d: "بعد 3 أيام", invoice_escalate: "بعد 7 أيام: تنبيهك",
};
export const REMINDER_STATUS: Record<string, string> = { pending: "مجدول", sent: "أُرسل", failed: "فشل", cancelled: "أُلغي" };
