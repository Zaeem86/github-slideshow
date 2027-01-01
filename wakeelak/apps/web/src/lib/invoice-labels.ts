import type { MessageKey } from "@wakeelak/i18n";

export function invoiceState(i: { status: string; dueDate: Date; escalatedAt?: Date | null }, now = new Date()): [MessageKey, string] {
  if (i.status === "paid") return ["invState.paid", "ok"];
  if (i.status === "void") return ["invState.void", "mute"];
  if (i.status === "payment_claimed") return ["invState.claimed", "warn"];
  if (i.escalatedAt) return ["invState.escalated", "bad"];
  if (i.dueDate < now) return ["invState.overdue", "bad"];
  return ["invState.open", "co"];
}

export function daysLate(due: Date, now = new Date()): number {
  return Math.floor((now.getTime() - due.getTime()) / 86_400_000) + 1;
}

export const INVOICE_REMINDER_LABEL: Record<string, MessageKey> = {
  invoice_before_7d: "invRem.before7", invoice_before_3d: "invRem.before3", invoice_due: "invRem.due",
  invoice_overdue_3d: "invRem.after3", invoice_escalate: "invRem.escalate",
};
export const REMINDER_STATUS: Record<string, MessageKey> = { pending: "remStatus.pending", sent: "remStatus.sent", failed: "remStatus.failed", cancelled: "remStatus.cancelled" };
