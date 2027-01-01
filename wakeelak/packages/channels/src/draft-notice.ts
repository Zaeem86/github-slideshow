/**
 * Approval mode: tells the owner by email that a reply is waiting, at most once per half hour.
 * The email holds no customer data, only a link to the inbox.
 */
import { and, count, eq, isNull, lt, or } from "drizzle-orm";
import { businesses, db, replyDrafts, users } from "@wakeelak/db";
import { dirOf, toLocale, translator, type Locale } from "@wakeelak/i18n";
import { mailConfigured, sendMail, type Mail } from "./mail";

export const DRAFT_NOTICE_EVERY_MS = 30 * 60_000;

export function draftNoticeEmail(locale: Locale, o: { to: string; business: string; count: number; link: string }): Mail {
  const t = translator(locale);
  const subject = t("appr.mailSubject", { business: o.business });
  const body = t("appr.mailBody", { count: o.count });
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const html = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;max-width:560px;margin:auto;padding:16px">`
    + `<p>${esc(body)}</p><p style="margin:24px 0"><a href="${esc(o.link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(t("appr.mailButton"))}</a></p></body></html>`;
  return { to: o.to, subject, text: `${body}\n\n${t("appr.mailButton")}: ${o.link}`, html };
}

/** Returns true when an email was sent. */
export async function notifyDraftWaiting(businessId: string, now = new Date(), send?: (m: Mail) => Promise<void>): Promise<boolean> {
  if (!send && !mailConfigured()) return false;
  const [b] = await db.update(businesses).set({ draftNoticeAt: now })
    .where(and(eq(businesses.id, businessId), or(isNull(businesses.draftNoticeAt), lt(businesses.draftNoticeAt, new Date(now.getTime() - DRAFT_NOTICE_EVERY_MS)))))
    .returning({ name: businesses.name, locale: businesses.locale });
  if (!b) return false;
  const [owner] = await db.select({ email: users.email, locale: users.locale }).from(users)
    .where(and(eq(users.businessId, businessId), eq(users.role, "owner"))).limit(1);
  const [waiting] = await db.select({ n: count() }).from(replyDrafts).where(eq(replyDrafts.businessId, businessId));
  if (!owner || !waiting.n) return false;
  const link = `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/dashboard/inbox`;
  try {
    await (send ?? sendMail)(draftNoticeEmail(toLocale(owner.locale ?? b.locale), { to: owner.email, business: b.name, count: waiting.n, link }));
  } catch (e) {
    await db.update(businesses).set({ draftNoticeAt: null }).where(eq(businesses.id, businessId)); // try again with the next draft
    throw e;
  }
  return true;
}
