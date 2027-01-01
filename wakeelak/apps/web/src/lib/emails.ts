import { dirOf, translator, type Locale, type MessageKey } from "@wakeelak/i18n";
import type { Mail } from "@wakeelak/channels";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * One email in plain text and HTML. The body's "{link}" paragraph becomes a button in the HTML version
 * (with the address under it, for mail apps that hide buttons).
 */
function compose(locale: Locale, to: string, subjectKey: MessageKey, bodyKey: MessageKey, buttonKey: MessageKey, link: string, vars: Record<string, string | number>): Mail {
  const t = translator(locale);
  const subject = t(subjectKey, vars);
  const body = t(bodyKey, { ...vars, link: "\u0000" });
  const footer = t("mail.footer");
  const text = `${body.replace("\u0000", link)}\n\n—\n${footer}`;
  const paras = body.split(/\n{2,}/).map((p) => p.includes("\u0000")
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(t(buttonKey))}</a></p>`
      + `<p style="font-size:13px;color:#555;word-break:break-all" dir="ltr">${esc(link)}</p>`
    : `<p>${esc(p).replace(/\n/g, "<br>")}</p>`);
  const html = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;max-width:560px;margin:auto;padding:16px">`
    + paras.join("") + `<hr style="border:none;border-top:1px solid #ddd;margin:24px 0"><p style="font-size:12px;color:#777">${esc(footer)}</p></body></html>`;
  return { to, subject, text, html };
}

export const inviteEmail = (locale: Locale, p: { to: string; name: string; inviter: string; business: string; link: string; days: number }) =>
  compose(locale, p.to, "mail.inviteSubject", "mail.inviteBody", "mail.inviteButton", p.link, { name: p.name, inviter: p.inviter, business: p.business, days: p.days });

export const resetEmail = (locale: Locale, p: { to: string; name: string; link: string; minutes: number }) =>
  compose(locale, p.to, "mail.resetSubject", "mail.resetBody", "mail.resetButton", p.link, { name: p.name, minutes: p.minutes });

/** To the platform team: a business sent a support message. */
export const feedbackEmail = (locale: Locale, p: { to: string; author: string; email: string; business: string; kind: string; body: string; link: string }) =>
  compose(locale, p.to, "mail.feedbackSubject", "mail.feedbackBody", "mail.feedbackButton", p.link, { author: p.author, email: p.email, business: p.business, kind: p.kind, body: p.body });

/** The platform team's answer, to whoever wrote. */
export const replyEmail = (locale: Locale, p: { to: string; name: string; message: string; reply: string; link: string }) =>
  compose(locale, p.to, "mail.replySubject", "mail.replyBody", "mail.replyButton", p.link, { name: p.name, message: p.message, reply: p.reply });

/** To the address an account no longer signs in with. */
export const emailChangedEmail = (locale: Locale, p: { to: string; name: string; email: string }) =>
  compose(locale, p.to, "mail.emailChangedSubject", "mail.emailChangedBody", "mail.resetButton", "", { name: p.name, email: p.email });

/** To the new address: the sign-in email changes only when this link is used. */
export const confirmEmailEmail = (locale: Locale, p: { to: string; name: string; link: string; minutes: number }) =>
  compose(locale, p.to, "mail.confirmEmailSubject", "mail.confirmEmailBody", "mail.confirmEmailButton", p.link, { name: p.name, minutes: p.minutes });

export const platformInviteEmail = (locale: Locale, p: { to: string; name: string; inviter: string; link: string; days: number }) =>
  compose(locale, p.to, "mail.platformInviteSubject", "mail.platformInviteBody", "mail.inviteButton", p.link, { name: p.name, inviter: p.inviter, days: p.days });
