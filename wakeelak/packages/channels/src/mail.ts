import nodemailer, { type Transporter } from "nodemailer";

/*
 * Email through any SMTP service (Brevo, Postmark, Resend, Mailgun, your own mail server…):
 *   SMTP_URL=smtps://user:password@smtp.example.com:465   (or smtp://…:587, upgraded with STARTTLS)
 *   MAIL_FROM="Wakeelak <no-reply@example.com>"
 * SMTP_URL=log prints messages to the server log instead (local development).
 * Without SMTP_URL nothing is sent, and the app shows links to copy instead.
 */

export type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };

export class MailError extends Error {}

export const mailConfigured = () => !!process.env.SMTP_URL?.trim();

let transporter: Transporter | null = null;
let transporterUrl = "";

function transport(url: string) {
  if (!transporter || transporterUrl !== url) {
    const u = new URL(url);
    const secure = u.protocol === "smtps:";
    transporter = nodemailer.createTransport({
      host: u.hostname,
      port: Number(u.port) || (secure ? 465 : 587),
      secure,
      auth: u.username ? { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) } : undefined,
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    });
    transporterUrl = url;
  }
  return transporter;
}

export async function sendMail(mail: Mail): Promise<void> {
  const url = process.env.SMTP_URL?.trim();
  if (!url) throw new MailError("SMTP_URL is not set");
  if (url === "log") {
    console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`);
    return;
  }
  const from = process.env.MAIL_FROM?.trim() || "Wakeelak <no-reply@localhost>";
  try {
    await transport(url).sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers });
  } catch (e) {
    throw new MailError(`Sending email failed: ${(e as Error).message}`);
  }
}
