/**
 * The connected mailbox: connecting it, reading what arrives, sorting it, handing customers' mail to the
 * assistant, sending the replies, moving unwanted mail to the trash, and telling the owner about new mail.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import MailComposer from "nodemailer/lib/mail-composer";
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { entitlements, sortEmail, usageMonth, type EmailCategory, noteNewMail } from "@wakeelak/agent";
import { businesses, calendarConnections, channels, conversations, customers, db, emailAccounts, emails, messages, usage, users } from "@wakeelak/db";
import { dirOf, msg, toLocale, translator, type Locale, type MessageKey } from "@wakeelak/i18n";
import { authorizeUrl, exchangeCode, providerConfigured, refreshAccess, revokeToken, CalendarAuthError } from "./calendar-api";
import { decryptSecret, encryptSecret } from "./crypto";
import { checkSmtp, gmailMailbox, imapMailbox, MailboxAuthError, parseEmail, type FetchedEmail, type ImapSettings, type Mailbox, type ParsedEmail } from "./email-api";
import { MailHostError } from "./email-hosts";
import { mailConfigured, sendMail, type Mail } from "./mail";

export type EmailAccount = typeof emailAccounts.$inferSelect;
export const EMAIL_NOTIFY = ["all", "customers", "off"] as const;
export type EmailNotify = (typeof EMAIL_NOTIFY)[number];

const SYNC_EVERY_MS = 55_000;
const BATCH = 20;
/** Older mail (after a long stop) is listed but not answered */
const ANSWER_WITHIN_MS = 3 * 86_400_000;
const KEEP_MS = 90 * 86_400_000;
/** Model calls for sorting per business and day, so a flood of junk can't run up the bill */
const SORTS_PER_DAY = 300;
const NOTICE_EVERY_MS = 10 * 60_000;

export const gmailSignInConfigured = () => process.env.GMAIL_SIGN_IN === "1" && providerConfigured("google");

/* ---------- connecting ---------- */

export type ConnectFailure = "login" | "host" | "failed" | "state" | "permission";
export type EmailConnectResult = { ok: true } | { ok: false; why: ConnectFailure };

const GMAIL_SCOPE = "openid email https://www.googleapis.com/auth/gmail.modify";
const STATE_MS = 10 * 60_000;
type State = { userId: string; provider: "gmail"; verifier: string; exp: number };

export function gmailSignInUrl(userId: string, redirectUri: string, now = Date.now()) {
  const verifier = randomBytes(32).toString("base64url");
  const state = Buffer.from(encryptSecret(JSON.stringify({ userId, provider: "gmail", verifier, exp: now + STATE_MS } satisfies State))).toString("base64url");
  return authorizeUrl("google", { redirectUri, state, challenge: createHash("sha256").update(verifier).digest("base64url"), scope: GMAIL_SCOPE });
}

export async function connectGmail(o: { code: string; state: string; userId: string; redirectUri: string; now?: number }): Promise<EmailConnectResult> {
  let s: State;
  try {
    s = JSON.parse(decryptSecret(Buffer.from(o.state, "base64url").toString("utf8"))) as State;
  } catch {
    return { ok: false, why: "state" };
  }
  if (s.provider !== "gmail" || s.userId !== o.userId || s.exp < (o.now ?? Date.now()) || !gmailSignInConfigured()) return { ok: false, why: "state" };
  const [user] = await db.select({ businessId: users.businessId }).from(users).where(eq(users.id, o.userId)).limit(1);
  if (!user) return { ok: false, why: "state" };
  let tokens;
  try {
    tokens = await exchangeCode("google", { code: o.code, redirectUri: o.redirectUri, verifier: s.verifier });
  } catch (e) {
    console.error("[email] sign-in:", (e as Error).message);
    return { ok: false, why: "failed" };
  }
  // Google lets people untick the permission
  if (!tokens.scope.includes("/auth/gmail.modify")) return { ok: false, why: "permission" };
  if (!tokens.refreshToken || !tokens.account) return { ok: false, why: "failed" };
  await saveAccount(user.businessId, {
    provider: "gmail", address: tokens.account.toLowerCase(), secret: encryptSecret(tokens.refreshToken),
    accessToken: encryptSecret(tokens.accessToken), accessExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
    imapHost: null, imapPort: null, smtpHost: null, smtpPort: null, cursor: String(Date.now()),
  });
  return { ok: true };
}

const PRESETS: Record<string, [imap: string, smtp: string, smtpPort: number]> = {
  "gmail.com": ["imap.gmail.com", "smtp.gmail.com", 465],
  "googlemail.com": ["imap.gmail.com", "smtp.gmail.com", 465],
  "yahoo.com": ["imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465],
  "icloud.com": ["imap.mail.me.com", "smtp.mail.me.com", 587],
  "me.com": ["imap.mail.me.com", "smtp.mail.me.com", 587],
};

/** Server names for the address's provider; for an own domain, the usual guess. */
export function mailServers(address: string, typed: { imapHost?: string; smtpHost?: string; smtpPort?: number }) {
  const domain = address.split("@")[1]?.toLowerCase() ?? "";
  const [imap, smtp, port] = PRESETS[domain] ?? [`imap.${domain}`, `smtp.${domain}`, 465];
  return { imapHost: typed.imapHost || imap, imapPort: Number(process.env.EMAIL_TEST_IMAP_PORT ?? 993), smtpHost: typed.smtpHost || smtp, smtpPort: typed.smtpPort || Number(process.env.EMAIL_TEST_SMTP_PORT ?? port) };
}

export async function connectImap(businessId: string, o: { address: string; password: string; imapHost?: string; smtpHost?: string; smtpPort?: number }): Promise<EmailConnectResult> {
  const settings: ImapSettings = { address: o.address.toLowerCase(), password: o.password, ...mailServers(o.address, o) };
  let cursor: string;
  try {
    const box = await imapMailbox(settings);
    try {
      cursor = await box.start();
      await checkSmtp(settings);
    } finally {
      await box.close();
    }
  } catch (e) {
    console.error("[email] connect:", (e as Error).message);
    if (e instanceof MailboxAuthError || (e as { code?: string }).code === "EAUTH") return { ok: false, why: "login" };
    return { ok: false, why: e instanceof MailHostError || /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|certificate/i.test((e as Error).message) ? "host" : "failed" };
  }
  await saveAccount(businessId, {
    provider: "imap", address: settings.address, secret: encryptSecret(o.password), accessToken: null, accessExpiresAt: null,
    imapHost: settings.imapHost, imapPort: settings.imapPort, smtpHost: settings.smtpHost, smtpPort: settings.smtpPort, cursor,
  });
  return { ok: true };
}

type NewAccount = Pick<EmailAccount, "provider" | "address" | "secret" | "accessToken" | "accessExpiresAt" | "imapHost" | "imapPort" | "smtpHost" | "smtpPort" | "cursor">;

async function saveAccount(businessId: string, values: NewAccount) {
  await db.transaction(async (tx) => {
    const [channel] = await tx.insert(channels).values({ businessId, kind: "email", externalId: businessId, displayName: values.address })
      .onConflictDoUpdate({ target: [channels.kind, channels.externalId], set: { active: true, displayName: values.address } })
      .returning({ id: channels.id });
    const [old] = await tx.select().from(emailAccounts).where(eq(emailAccounts.businessId, businessId)).limit(1);
    // another mailbox: its mail list has nothing to do with this one
    if (old && old.address !== values.address) await tx.delete(emailAccounts).where(eq(emailAccounts.id, old.id));
    const set = { ...values, channelId: channel.id, status: "ok" as const, lastAttemptAt: null };
    await tx.insert(emailAccounts).values({ businessId, ...set })
      .onConflictDoUpdate({ target: emailAccounts.businessId, set });
  });
}

export async function getEmailAccount(businessId: string) {
  const [a] = await db.select().from(emailAccounts).where(eq(emailAccounts.businessId, businessId)).limit(1);
  return a ?? null;
}

export async function setEmailSettings(businessId: string, values: { autoReply: boolean; notify: EmailNotify }) {
  await db.update(emailAccounts).set(values).where(eq(emailAccounts.businessId, businessId));
}

/** Forgets the mailbox and the list of its mail. Conversations already started stay in the inbox. */
export async function disconnectEmail(businessId: string) {
  const a = await getEmailAccount(businessId);
  if (!a) return;
  // revoking at Google withdraws every permission of that account, so not while its calendar is synced
  const [calendar] = await db.select({ id: calendarConnections.id }).from(calendarConnections)
    .where(and(eq(calendarConnections.provider, "google"), sql`lower(${calendarConnections.account}) = ${a.address}`)).limit(1);
  if (a.provider === "gmail" && !calendar) await revokeToken("google", decryptSecret(a.secret)).catch((e) => console.error("[email] revoke:", (e as Error).message));
  await db.transaction(async (tx) => {
    await tx.delete(emailAccounts).where(eq(emailAccounts.id, a.id));
    await tx.update(channels).set({ active: false }).where(eq(channels.id, a.channelId));
  });
}

export async function openMailbox(a: EmailAccount, now = new Date()): Promise<Mailbox> {
  if (a.provider === "imap") return imapMailbox({ address: a.address, password: decryptSecret(a.secret), imapHost: a.imapHost!, imapPort: a.imapPort!, smtpHost: a.smtpHost!, smtpPort: a.smtpPort! });
  if (a.accessToken && a.accessExpiresAt && a.accessExpiresAt.getTime() > now.getTime() + 60_000) return gmailMailbox(decryptSecret(a.accessToken));
  try {
    const t = await refreshAccess("google", decryptSecret(a.secret));
    await db.update(emailAccounts).set({
      accessToken: encryptSecret(t.accessToken), accessExpiresAt: new Date(now.getTime() + t.expiresIn * 1000),
      ...(t.refreshToken ? { secret: encryptSecret(t.refreshToken) } : {}),
    }).where(eq(emailAccounts.id, a.id));
    return gmailMailbox(t.accessToken);
  } catch (e) {
    if (e instanceof CalendarAuthError) throw new MailboxAuthError("access withdrawn");
    throw e;
  }
}

/* ---------- reading ---------- */

/** Puts a customer's email into a conversation, like a chat message. Returns the conversation, or null if it was there already. */
async function toConversation(a: EmailAccount, e: typeof emails.$inferSelect): Promise<string | null> {
  const address = (e.replyTo ?? e.fromAddress).toLowerCase();
  return db.transaction(async (tx) => {
    let [customer] = await tx.select({ id: customers.id }).from(customers)
      .where(and(eq(customers.businessId, a.businessId), sql`lower(${customers.email}) = ${address}`)).limit(1);
    if (!customer) {
      // a contact form's sender name is the website, not the person
      const name = address === e.fromAddress ? e.fromName ?? address : address;
      [customer] = await tx.insert(customers).values({ businessId: a.businessId, email: address, name }).returning({ id: customers.id });
    }
    let [conv] = await tx.select({ id: conversations.id }).from(conversations)
      .where(and(eq(conversations.businessId, a.businessId), eq(conversations.customerId, customer.id), eq(conversations.channelId, a.channelId), ne(conversations.status, "closed")))
      .orderBy(desc(conversations.lastMessageAt)).limit(1);
    if (!conv) [conv] = await tx.insert(conversations).values({ businessId: a.businessId, customerId: customer.id, channelId: a.channelId }).returning({ id: conversations.id });
    const added = await tx.insert(messages)
      .values({ businessId: a.businessId, conversationId: conv.id, role: "customer", body: `${e.subject}\n\n${e.body.slice(0, 4000)}`.trim(), externalId: `email:${a.id}:${e.remoteId}` })
      .onConflictDoNothing({ target: messages.externalId }).returning({ id: messages.id });
    await tx.update(emails).set({ conversationId: conv.id }).where(eq(emails.id, e.id));
    if (!added.length) return null;
    await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
    return conv.id;
  });
}

async function sortOne(client: Anthropic, a: EmailAccount, b: typeof businesses.$inferSelect, p: ParsedEmail, now: Date): Promise<{ category: EmailCategory; summary: string | null }> {
  // mailing lists and machine mail are recognised without asking the model
  if (p.automated) return { category: p.bulk ? "newsletter" : "other", summary: null };
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(emails)
    .where(and(eq(emails.businessId, a.businessId), eq(emails.automated, false), sql`${emails.createdAt} > ${new Date(now.getTime() - 86_400_000)}`));
  if (n >= SORTS_PER_DAY) return { category: "other", summary: null };
  const sorted = await sortEmail(client, { business: b, from: `${p.fromName ?? ""} <${p.fromAddress}>`, subject: p.subject, body: p.body });
  await db.insert(usage).values({ businessId: a.businessId, month: usageMonth(now), ...sorted.usage })
    .onConflictDoUpdate({ target: [usage.businessId, usage.month], set: {
      inputTokens: sql`${usage.inputTokens} + ${sorted.usage.inputTokens}`, outputTokens: sql`${usage.outputTokens} + ${sorted.usage.outputTokens}`,
    } });
  return sorted;
}

async function takeIn(client: Anthropic, a: EmailAccount, b: typeof businesses.$inferSelect, f: FetchedEmail, now: Date, onCustomerMail: (conversationId: string) => Promise<unknown>) {
  if (!f.remoteId) return;
  // one unreadable message must not stop the ones after it
  const p = await parseEmail(f.raw).catch((e) => void console.error("[email] unreadable:", (e as Error).message));
  const platform = /<([^>]+)>/.exec(process.env.MAIL_FROM ?? "")?.[1] ?? process.env.MAIL_FROM ?? "";
  // our own notices, and what the mailbox sent to itself
  if (!p || p.ours || p.fromAddress === a.address || p.fromAddress === platform.toLowerCase()) return;
  const sorted = await sortOne(client, a, b, p, now);
  const [saved] = await db.insert(emails).values({
    businessId: a.businessId, accountId: a.id, remoteId: f.remoteId, threadId: f.threadId, messageId: p.messageId,
    fromAddress: p.fromAddress, fromName: p.fromName, replyTo: p.replyTo, subject: p.subject, body: p.body,
    category: sorted.category, summary: sorted.summary, automated: p.automated, receivedAt: f.receivedAt,
  }).onConflictDoNothing({ target: [emails.accountId, emails.remoteId] }).returning();
  if (!saved || saved.category !== "customer" || p.automated || now.getTime() - f.receivedAt.getTime() > ANSWER_WITHIN_MS) return;
  await noteNewMail(a.businessId, now).catch((e) => console.error("[notify]", (e as Error).message));
  const conversationId = await toConversation(a, saved);
  if (conversationId) await onCustomerMail(conversationId);
}

/** Reads one mailbox's new mail. The cursor moves past each message only once it is saved. */
export async function syncEmailAccount(client: Anthropic, a: EmailAccount, onCustomerMail: (conversationId: string) => Promise<unknown>, now = new Date()): Promise<"ok" | "error" | "reconnect" | "paused"> {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, a.businessId)).limit(1);
  if (!b || !entitlements(b, now).features.has("email")) return "paused";
  let box: Mailbox | null = null;
  try {
    box = await openMailbox(a, now);
    const found = await box.fetch(a.cursor, BATCH, async (ids) => new Set(ids.length
      ? (await db.select({ id: emails.remoteId }).from(emails).where(and(eq(emails.accountId, a.id), inArray(emails.remoteId, ids)))).map((r) => r.id)
      : []));
    for (const f of found) {
      await takeIn(client, a, b, f, now, onCustomerMail);
      await db.update(emailAccounts).set({ cursor: f.cursor }).where(eq(emailAccounts.id, a.id));
    }
    await db.update(emailAccounts).set({ status: "ok", lastSyncedAt: now }).where(eq(emailAccounts.id, a.id));
    return "ok";
  } catch (e) {
    const status = e instanceof MailboxAuthError ? "reconnect" as const : "error" as const;
    console.error(`[email] ${a.id}:`, (e as Error).message);
    await db.update(emailAccounts).set({ status }).where(eq(emailAccounts.id, a.id));
    return status;
  } finally {
    await box?.close();
  }
}

/** The worker's tick: every mailbox that is due, one worker each. */
export async function processEmailSync(client: Anthropic, onCustomerMail: (conversationId: string) => Promise<unknown>, now = new Date()) {
  const run = { ok: 0, failed: 0, reconnect: 0 };
  if (!process.env.ENCRYPTION_KEY) return run;
  // here rather than in a mailbox's sync, so that a paused or signed-out mailbox is cleared too
  await db.delete(emails).where(lt(emails.receivedAt, new Date(now.getTime() - KEEP_MS)));
  const due = and(ne(emailAccounts.status, "reconnect"), or(isNull(emailAccounts.lastAttemptAt), lt(emailAccounts.lastAttemptAt, new Date(now.getTime() - SYNC_EVERY_MS))));
  for (const { id } of await db.select({ id: emailAccounts.id }).from(emailAccounts).where(due)) {
    const [a] = await db.update(emailAccounts).set({ lastAttemptAt: now }).where(and(eq(emailAccounts.id, id), due)).returning();
    if (!a) continue;
    const result = await syncEmailAccount(client, a, onCustomerMail, now);
    if (result === "ok") run.ok++;
    else if (result === "error") run.failed++;
    else if (result === "reconnect") run.reconnect++;
    await notifyNewEmail(a.id, now).catch((e) => console.error("[email] notice:", (e as Error).message));
  }
  return run;
}

/* ---------- replying ---------- */

export type ReplyOutcome = { ok: true } | { ok: false; note: string };

/** Sends the assistant's or the team's message as a reply to the customer's latest email. */
export async function sendEmailReply(m: { id: string; businessId: string; conversationId: string; body: string; role: string }): Promise<ReplyOutcome> {
  const a = await getEmailAccount(m.businessId);
  if (!a) return { ok: false, note: msg("note.emailGone") };
  const [last] = await db.select().from(emails).where(and(eq(emails.conversationId, m.conversationId), eq(emails.accountId, a.id))).orderBy(desc(emails.receivedAt)).limit(1);
  const [b] = await db.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, m.businessId)).limit(1);
  // a conversation the business started itself has nothing to answer yet
  const to = last ? last.replyTo ?? last.fromAddress : (await db.select({ email: customers.email }).from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId)).where(eq(conversations.id, m.conversationId)).limit(1))[0]?.email;
  if (!to) return { ok: false, note: msg("note.emailGone") };
  const raw = await new MailComposer({
    from: { name: b.name, address: a.address }, to, text: m.body,
    subject: !last ? b.name : /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`,
    inReplyTo: last?.messageId ?? undefined, references: last?.messageId ?? undefined,
    headers: m.role === "agent" ? { "Auto-Submitted": "auto-replied" } : {},
  }).compile().build();
  let box: Mailbox | null = null;
  try {
    box = await openMailbox(a);
    await box.send({ raw, from: a.address, to, threadId: last?.threadId ?? null });
    return { ok: true };
  } catch (e) {
    if (e instanceof MailboxAuthError) {
      await db.update(emailAccounts).set({ status: "reconnect" }).where(eq(emailAccounts.id, a.id));
      return { ok: false, note: msg("note.emailGone") };
    }
    throw e; // the queue retries
  } finally {
    await box?.close();
  }
}

/**
 * A new email from the business's mailbox, written by a member. It is kept as a conversation, so that the
 * answer lands in the same place. Returns the conversation, or null without a working mailbox.
 */
export async function sendNewEmail(businessId: string, o: { to: string; subject: string; body: string }): Promise<string | null> {
  const a = await getEmailAccount(businessId);
  if (!a || a.status === "reconnect") return null;
  const to = o.to.trim().toLowerCase();
  const subject = o.subject.replace(/\s+/g, " ").trim();
  const [b] = await db.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const raw = await new MailComposer({ from: { name: b.name, address: a.address }, to, subject, text: o.body }).compile().build();
  const box = await openMailbox(a);
  try {
    await box.send({ raw, from: a.address, to, threadId: null });
  } finally {
    await box.close();
  }
  return db.transaction(async (tx) => {
    let [customer] = await tx.select({ id: customers.id }).from(customers)
      .where(and(eq(customers.businessId, businessId), sql`lower(${customers.email}) = ${to}`)).limit(1);
    if (!customer) [customer] = await tx.insert(customers).values({ businessId, email: to, name: to }).returning({ id: customers.id });
    let [conv] = await tx.select({ id: conversations.id }).from(conversations)
      .where(and(eq(conversations.businessId, businessId), eq(conversations.customerId, customer.id), eq(conversations.channelId, a.channelId), ne(conversations.status, "closed")))
      .orderBy(desc(conversations.lastMessageAt)).limit(1);
    if (!conv) [conv] = await tx.insert(conversations).values({ businessId, customerId: customer.id, channelId: a.channelId }).returning({ id: conversations.id });
    await tx.insert(messages).values({ businessId, conversationId: conv.id, role: "staff", body: `${subject}\n\n${o.body}`, externalId: `email-out:${randomUUID()}`, deliveryStatus: "sent" });
    await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
    return conv.id;
  });
}

/* ---------- the dashboard's actions ---------- */

/** Moves messages to the mailbox's trash. Returns how many moved. */
export async function trashEmails(businessId: string, ids: string[], now = new Date()): Promise<number> {
  const a = await getEmailAccount(businessId);
  if (!a || !ids.length) return 0;
  const rows = await db.select({ id: emails.id, remoteId: emails.remoteId }).from(emails)
    .where(and(eq(emails.businessId, businessId), eq(emails.accountId, a.id), inArray(emails.id, ids), isNull(emails.trashedAt)));
  if (!rows.length) return 0;
  const box = await openMailbox(a, now);
  let moved = 0;
  try {
    for (const r of rows) {
      await box.trash(r.remoteId);
      await db.update(emails).set({ trashedAt: now, notifiedAt: now }).where(eq(emails.id, r.id));
      moved++;
    }
  } finally {
    await box.close();
  }
  return moved;
}

/** The team asks the assistant to answer an email that wasn't sorted as a customer's. */
export async function assistEmail(businessId: string, emailId: string): Promise<string | null> {
  const a = await getEmailAccount(businessId);
  if (!a) return null;
  const [e] = await db.select().from(emails).where(and(eq(emails.id, emailId), eq(emails.businessId, businessId), eq(emails.accountId, a.id), isNull(emails.trashedAt))).limit(1);
  if (!e) return null;
  await db.update(emails).set({ category: "customer" }).where(eq(emails.id, e.id));
  return toConversation(a, e);
}

/* ---------- telling the owner ---------- */

export function newEmailNotice(locale: Locale, o: { to: string; business: string; items: { from: string; subject: string; summary: string | null; category: string }[]; total: number; link: string; approval: boolean }): Mail {
  const t = translator(locale);
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const intro = t("eml.noticeBody", { count: o.total }) + (o.approval ? ` ${t("eml.noticeApproval")}` : "");
  const line = (i: (typeof o.items)[number]) => `${i.from} — ${i.subject || t("eml.noSubject")} [${t(`eml.cat.${i.category}` as MessageKey)}]`;
  const html = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;max-width:560px;margin:auto;padding:16px">`
    + `<p>${esc(intro)}</p><ul style="padding-inline-start:18px">${o.items.map((i) => `<li style="margin-bottom:10px"><bdi>${esc(line(i))}</bdi>${i.summary ? `<br><span style="color:#555">${esc(i.summary)}</span>` : ""}</li>`).join("")}</ul>`
    + `<p style="margin:24px 0"><a href="${esc(o.link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(t("eml.noticeButton"))}</a></p></body></html>`;
  return {
    to: o.to, subject: t("eml.noticeSubject", { business: o.business, count: o.total }),
    text: `${intro}\n\n${o.items.map((i) => `- ${line(i)}${i.summary ? `\n  ${i.summary}` : ""}`).join("\n")}\n\n${t("eml.noticeButton")}: ${o.link}`, html,
    // so the sync skips it if the owner's address is the connected mailbox
    headers: { "X-Wakeelak-Notice": "1", "Auto-Submitted": "auto-generated" },
  };
}

/** One email to the owner about what arrived, at most every ten minutes. */
export async function notifyNewEmail(accountId: string, now = new Date(), send?: (m: Mail) => Promise<void>): Promise<boolean> {
  if (!send && !mailConfigured()) return false;
  const [a] = await db.select().from(emailAccounts).where(eq(emailAccounts.id, accountId)).limit(1);
  if (!a) return false;
  const pending = await db.select().from(emails).where(and(eq(emails.accountId, a.id), isNull(emails.notifiedAt))).orderBy(desc(emails.receivedAt));
  if (!pending.length) return false;
  const wanted = pending.filter((e) => (a.notify === "all" ? e.category !== "spam" : a.notify === "customers" ? e.category === "customer" || e.category === "personal" : false));
  const done = (rows: typeof pending) => db.update(emails).set({ notifiedAt: now }).where(inArray(emails.id, rows.map((e) => e.id)));
  if (!wanted.length) {
    await done(pending);
    return false;
  }
  const [claimed] = await db.update(emailAccounts).set({ notifiedAt: now })
    .where(and(eq(emailAccounts.id, a.id), or(isNull(emailAccounts.notifiedAt), lt(emailAccounts.notifiedAt, new Date(now.getTime() - NOTICE_EVERY_MS)))))
    .returning({ id: emailAccounts.id });
  if (!claimed) return false;
  const [b] = await db.select().from(businesses).where(eq(businesses.id, a.businessId)).limit(1);
  const [owner] = await db.select({ email: users.email, locale: users.locale }).from(users).where(and(eq(users.businessId, a.businessId), eq(users.role, "owner"))).limit(1);
  if (!b || !owner) return false;
  const link = `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/dashboard/email`;
  try {
    await (send ?? sendMail)(newEmailNotice(toLocale(owner.locale ?? b.locale), {
      to: owner.email, business: b.name, total: wanted.length, link,
      approval: (b.approvalMode || !a.autoReply) && wanted.some((e) => e.category === "customer" && !!e.conversationId),
      items: wanted.slice(0, 10).map((e) => ({ from: e.fromName ? `${e.fromName} <${e.fromAddress}>` : e.fromAddress, subject: e.subject, summary: e.summary, category: e.category })),
    }));
  } catch (e) {
    await db.update(emailAccounts).set({ notifiedAt: a.notifiedAt }).where(eq(emailAccounts.id, a.id));
    throw e;
  }
  await done(pending);
  return true;
}
