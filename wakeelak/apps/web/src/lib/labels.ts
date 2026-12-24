import type { MessageKey } from "@wakeelak/i18n";

export const CONV_STATUS: Record<string, [MessageKey, string]> = {
  bot: ["conv.bot", "co"], needs_human: ["conv.needsHuman", "bad"], human: ["conv.human", "ok"], closed: ["conv.closed", "warn"],
};
export const HANDOFF_REASON: Record<string, MessageKey> = {
  complaint: "handoff.complaint", refund: "handoff.refund", payment_claim: "handoff.paymentClaim", unknown: "handoff.unknown",
  customer_request: "handoff.customerRequest", refusal: "handoff.refusal", plan_limit: "handoff.planLimit",
};
export const CHANNEL: Record<string, MessageKey> = {
  whatsapp: "channel.whatsapp", web_widget: "channel.web", instagram: "channel.instagram", sms: "channel.sms", email: "channel.email",
};
export const DELIVERY: Record<string, MessageKey> = { sent: "delivery.sent", delivered: "delivery.delivered", read: "delivery.read", failed: "delivery.failed" };

export const STATE_LABEL: Record<string, MessageKey> = {
  trialing: "bill.trialing", trial_ended: "bill.trialEnded", active: "bill.active", past_due: "bill.pastDue", suspended: "bill.suspended", canceled: "bill.canceled",
};
