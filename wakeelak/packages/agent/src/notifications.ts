import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { businesses, conversations, db, handoffs, notifications } from "@wakeelak/db";
import { msg, type MessageKey } from "@wakeelak/i18n";

/** What the assistant can tell the team about. */
export const NOTIFY_EVENTS = ["handoff", "draft", "booking", "email"] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];

const REASONS: Record<string, MessageKey> = {
  complaint: "handoff.complaint", refund: "handoff.refund", payment_claim: "handoff.paymentClaim", unknown: "handoff.unknown",
  customer_request: "handoff.customerRequest", refusal: "handoff.refusal", plan_limit: "handoff.planLimit",
};
const QUIET_MS = 10 * 60_000;

/**
 * Notes something for the business's team, if they asked to hear about this kind. With `since`, nothing is
 * noted when the same kind already points to the same place from that moment on. Returns whether it was noted.
 */
export async function recordNotification(businessId: string, kind: NotifyEvent, text: string, link: string, since?: Date) {
  const [b] = await db.select({ events: businesses.notifyEvents }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b?.events.includes(kind)) return false;
  if (since) {
    const [seen] = await db.select({ id: notifications.id }).from(notifications)
      .where(and(eq(notifications.businessId, businessId), eq(notifications.kind, kind), eq(notifications.link, link), gte(notifications.createdAt, since))).limit(1);
    if (seen) return false;
  }
  await db.insert(notifications).values({ businessId, kind, text, link });
  return true;
}

/** A conversation that now needs a person: noted once per handoff. */
export async function noteHandoff(conversationId: string) {
  const [h] = await db.select({ businessId: handoffs.businessId, reason: handoffs.reason, createdAt: handoffs.createdAt }).from(handoffs)
    .innerJoin(conversations, eq(conversations.id, handoffs.conversationId))
    .where(and(eq(handoffs.conversationId, conversationId), isNull(handoffs.resolvedAt), eq(conversations.status, "needs_human")))
    .orderBy(desc(handoffs.createdAt)).limit(1);
  if (!h) return false;
  return recordNotification(h.businessId, "handoff", msg("ntf.handoff", { reason: `@${REASONS[h.reason] ?? "handoff.unknown"}` }), `/dashboard/inbox/${conversationId}`, h.createdAt);
}

/** A reply waits for approval: once in ten minutes for a conversation. */
export function noteDraft(businessId: string, conversationId: string, now = new Date()) {
  return recordNotification(businessId, "draft", msg("ntf.draft"), `/dashboard/inbox/${conversationId}`, new Date(now.getTime() - QUIET_MS));
}

/** New mail from a customer: one note in ten minutes is enough. */
export function noteNewMail(businessId: string, now = new Date()) {
  return recordNotification(businessId, "email", msg("ntf.email"), "/dashboard/email", new Date(now.getTime() - QUIET_MS));
}

/** The assistant booked, moved or cancelled an appointment. Never fails the booking. */
export async function noteBooking(businessId: string, what: "booked" | "moved" | "cancelled", a: { service?: string; date: string; time: string }) {
  try {
    await recordNotification(businessId, "booking", msg(`ntf.${what}`, { service: a.service ?? "—", date: a.date, time: a.time }), `/dashboard/calendar?d=${a.date}`);
  } catch (e) {
    console.error("[notify]", (e as Error).message);
  }
}
