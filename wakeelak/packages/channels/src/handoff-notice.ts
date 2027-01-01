/**
 * Emails the team as soon as a conversation needs a person. At most one email per business in five
 * minutes: handoffs in between are picked up by the worker's next tick after that. No customer data,
 * only how many conversations wait and a link to the inbox.
 */
import { and, count, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { businesses, conversations, db, handoffs, users } from "@wakeelak/db";
import { dirOf, toLocale, translator, type Locale } from "@wakeelak/i18n";
import { mailConfigured, sendMail, type Mail } from "./mail";

export const HANDOFF_NOTICE_EVERY_MS = 5 * 60_000;
/** An older handoff is no longer urgent: it is in the inbox and in the morning summary. */
const URGENT_FOR_MS = 24 * 3_600_000;
export const HANDOFF_ALERTS = ["off", "managers", "team"] as const;
export type HandoffAlerts = (typeof HANDOFF_ALERTS)[number];

export function handoffNoticeEmail(locale: Locale, o: { to: string; business: string; count: number; link: string }): Mail {
  const t = translator(locale);
  const subject = t("alert.mailSubject", { business: o.business });
  const body = t("alert.mailBody", { count: o.count });
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const html = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;max-width:560px;margin:auto;padding:16px">`
    + `<p>${esc(body)}</p><p style="margin:24px 0"><a href="${esc(o.link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(t("alert.mailButton"))}</a></p></body></html>`;
  return { to: o.to, subject, text: `${body}\n\n${t("alert.mailButton")}: ${o.link}`, html };
}

/**
 * Sends the business's alert if one is due. Returns whether the business has alerts on (so the caller
 * need not send a second email about the same message) and how many emails went out now.
 */
export async function notifyHandoffs(businessId: string, now = new Date(), send?: (m: Mail) => Promise<void>): Promise<{ on: boolean; sent: number }> {
  if (!send && !mailConfigured()) return { on: false, sent: 0 };
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b || b.handoffAlerts === "off") return { on: false, sent: 0 };
  const none = { on: true, sent: 0 };

  // waiting: not yet emailed about, recent, and nobody has taken the conversation
  const pending = await db.select({ id: handoffs.id }).from(handoffs)
    .innerJoin(conversations, eq(conversations.id, handoffs.conversationId))
    .where(and(
      eq(handoffs.businessId, businessId), isNull(handoffs.notifiedAt),
      gte(handoffs.createdAt, new Date(now.getTime() - URGENT_FOR_MS)), eq(conversations.status, "needs_human"),
    ));
  if (!pending.length) return none;

  // claim the five-minute slot, so two workers don't both send
  const [claimed] = await db.update(businesses).set({ handoffNoticeAt: now })
    .where(and(eq(businesses.id, businessId), or(isNull(businesses.handoffNoticeAt), lt(businesses.handoffNoticeAt, new Date(now.getTime() - HANDOFF_NOTICE_EVERY_MS)))))
    .returning({ id: businesses.id });
  if (!claimed) return none;

  const to = await db.select({ email: users.email, locale: users.locale }).from(users)
    .where(and(eq(users.businessId, businessId), b.handoffAlerts === "team" ? undefined : inArray(users.role, ["owner", "admin"])));
  const [waiting] = await db.select({ n: count() }).from(conversations)
    .where(and(eq(conversations.businessId, businessId), eq(conversations.status, "needs_human")));
  const link = `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/dashboard/inbox`;
  let sent = 0;
  let error: unknown;
  for (const u of to) {
    try {
      await (send ?? sendMail)(handoffNoticeEmail(toLocale(u.locale ?? b.locale), { to: u.email, business: b.name, count: waiting.n, link }));
      sent++;
    } catch (e) {
      error = e;
    }
  }
  if (!sent && error) {
    await db.update(businesses).set({ handoffNoticeAt: b.handoffNoticeAt }).where(eq(businesses.id, businessId)); // try again on the next tick
    throw error;
  }
  await db.update(handoffs).set({ notifiedAt: now }).where(inArray(handoffs.id, pending.map((p) => p.id)));
  return { on: true, sent };
}

/** The same for a conversation that was just processed. */
export async function notifyHandoffsFor(conversationId: string, now = new Date(), send?: (m: Mail) => Promise<void>) {
  const [c] = await db.select({ businessId: conversations.businessId }).from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.status, "needs_human"))).limit(1);
  return c ? notifyHandoffs(c.businessId, now, send) : { on: false, sent: 0 };
}

/** The worker's tick: the alerts held back by the five-minute limit, or by a failing mail server. */
export async function processHandoffAlerts(now = new Date(), send?: (m: Mail) => Promise<void>, businessIds?: string[]) {
  const run = { sent: 0, failed: 0 };
  if (!send && !mailConfigured()) return run;
  const due = await db.selectDistinct({ id: handoffs.businessId }).from(handoffs)
    .innerJoin(conversations, eq(conversations.id, handoffs.conversationId))
    .innerJoin(businesses, eq(businesses.id, handoffs.businessId))
    .where(and(
      isNull(handoffs.notifiedAt), gte(handoffs.createdAt, new Date(now.getTime() - URGENT_FOR_MS)),
      eq(conversations.status, "needs_human"), sql`${businesses.handoffAlerts} <> 'off'`,
      businessIds ? inArray(handoffs.businessId, businessIds) : undefined,
    ));
  for (const { id } of due) {
    try {
      run.sent += (await notifyHandoffs(id, now, send)).sent;
    } catch (e) {
      run.failed++;
      console.error("[handoff-alert]", (e as Error).message);
    }
  }
  return run;
}
