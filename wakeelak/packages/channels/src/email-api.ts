/**
 * The owner's mailbox, over the Gmail API (signed in with Google) or IMAP and SMTP (any provider, with an
 * app password). Only the inbox is read; "delete" moves to the trash; nothing is ever erased for good.
 */
import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import nodemailer from "nodemailer";
import { allowLocal, IMAP_PORTS, safeHost, SMTP_PORTS } from "./email-hosts";

export type FetchedEmail = { remoteId: string; threadId: string | null; raw: Buffer; receivedAt: Date; cursor: string };
export type OutgoingEmail = { raw: Buffer; from: string; to: string; threadId: string | null };

export interface Mailbox {
  /** The cursor meaning "mail that arrives from now on" */
  start(): Promise<string>;
  /** Up to `limit` unseen inbox messages after the cursor, oldest first */
  fetch(cursor: string, limit: number, seen: (ids: string[]) => Promise<Set<string>>): Promise<FetchedEmail[]>;
  send(mail: OutgoingEmail): Promise<void>;
  trash(remoteId: string): Promise<void>;
  close(): Promise<void>;
}

/** The sign-in or password no longer works: the owner has to connect again. */
export class MailboxAuthError extends Error {}

const MAX_BYTES = 300_000;
const TIMEOUT_MS = 20_000;

export type ImapSettings = { address: string; password: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number };

async function smtpTransport(s: ImapSettings) {
  const { address, servername } = await safeHost(s.smtpHost, s.smtpPort, SMTP_PORTS);
  return nodemailer.createTransport({
    host: address, port: s.smtpPort, secure: s.smtpPort === 465,
    requireTLS: !allowLocal(), ignoreTLS: allowLocal(), tls: { servername },
    auth: { user: s.address, pass: s.password },
    connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
  });
}

export async function checkSmtp(s: ImapSettings) {
  const t = await smtpTransport(s);
  try { await t.verify(); } finally { t.close(); }
}

export async function imapMailbox(s: ImapSettings): Promise<Mailbox> {
  const { address, servername } = await safeHost(s.imapHost, s.imapPort, IMAP_PORTS);
  const client = new ImapFlow({
    host: address, port: s.imapPort, servername, secure: !allowLocal(), ...(allowLocal() ? { doSTARTTLS: false } : {}),
    auth: { user: s.address, pass: s.password }, logger: false,
    connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: 60_000,
  });
  client.on("error", () => {}); // reported by the call that was waiting
  try {
    await client.connect();
  } catch (e) {
    client.close();
    if ((e as { authenticationFailed?: boolean }).authenticationFailed) throw new MailboxAuthError("login refused");
    throw e;
  }

  async function inbox() {
    const box = await client.mailboxOpen("INBOX");
    return { validity: String(box.uidValidity), next: box.uidNext };
  }
  async function folder(use: string, names: string[]) {
    const all = await client.list();
    return (all.find((f) => f.specialUse === use) ?? all.find((f) => names.includes(f.path)))?.path;
  }

  return {
    async start() {
      const { validity, next } = await inbox();
      return `${validity}:${next - 1}`;
    },
    async fetch(cursor, limit, seen) {
      const { validity, next } = await inbox();
      const [was, last] = cursor.split(":");
      // the server renumbered the folder: carry on from its end rather than read everything again
      if (was !== validity) return [{ remoteId: "", threadId: null, raw: Buffer.alloc(0), receivedAt: new Date(0), cursor: `${validity}:${next - 1}` }];
      const found = await client.search({ uid: `${Number(last) + 1}:*` }, { uid: true });
      const uids = (found || []).filter((u) => u > Number(last)).sort((a, b) => a - b).slice(0, limit);
      const known = await seen(uids.map((u) => `${validity}:${u}`));
      const out: FetchedEmail[] = [];
      for (const uid of uids) {
        const id = `${validity}:${uid}`;
        const m = known.has(id) ? false : await client.fetchOne(String(uid), { source: { maxLength: MAX_BYTES }, internalDate: true }, { uid: true });
        out.push({ remoteId: m ? id : "", threadId: null, raw: (m && m.source) || Buffer.alloc(0), receivedAt: new Date((m && m.internalDate) || Date.now()), cursor: id });
      }
      return out;
    },
    async send(mail) {
      const t = await smtpTransport(s);
      try {
        await t.sendMail({ envelope: { from: mail.from, to: mail.to }, raw: mail.raw });
      } catch (e) {
        if ((e as { code?: string }).code === "EAUTH") throw new MailboxAuthError("login refused");
        throw e;
      } finally {
        t.close();
      }
      // Gmail files sent mail itself; elsewhere keep a copy where the owner looks for it
      if (/gmail|googlemail/i.test(s.smtpHost)) return;
      try {
        const sent = await folder("\\Sent", ["Sent", "Sent Items", "Sent Messages"]);
        if (sent) await client.append(sent, mail.raw, ["\\Seen"]);
      } catch (e) {
        console.error("[email] copy to Sent:", (e as Error).message); // the reply itself has gone
      }
    },
    async trash(remoteId) {
      const { validity } = await inbox();
      const [was, uid] = remoteId.split(":");
      if (was !== validity) return;
      const trash = await folder("\\Trash", ["Trash", "Deleted Items", "Deleted Messages"]);
      if (!trash) throw new Error("no trash folder"); // never erase for good
      await client.messageMove(uid, trash, { uid: true });
    },
    async close() {
      await client.logout().catch(() => client.close());
    },
  };
}

/** GOOGLE_URL points at a local stand-in for tests. */
const gmailUrl = (path: string) => `${process.env.GOOGLE_URL?.replace(/\/$/, "") ?? "https://gmail.googleapis.com"}/gmail/v1/users/me/${path}`;

export function gmailMailbox(accessToken: string): Mailbox {
  async function api<T>(path: string, body?: unknown): Promise<T | null> {
    const res = await fetch(gmailUrl(path), {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) throw new MailboxAuthError("access refused");
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Gmail ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  }
  type Meta = { threadId?: string; internalDate?: string; sizeEstimate?: number; snippet?: string; raw?: string; payload?: { headers?: { name: string; value: string }[] } };

  return {
    async start() { return String(Date.now()); },
    async fetch(cursor, limit, seen) {
      // Gmail can index a message a little late, so look slightly behind the cursor
      const q = `in:inbox after:${Math.floor((Number(cursor) - 120_000) / 1000)}`;
      const ids: string[] = [];
      let page = "";
      for (let i = 0; i < 5; i++) {
        const r = await api<{ messages?: { id: string }[]; nextPageToken?: string }>(`messages?maxResults=100&q=${encodeURIComponent(q)}${page ? `&pageToken=${page}` : ""}`);
        ids.push(...(r?.messages ?? []).map((m) => m.id));
        if (!r?.nextPageToken) break;
        page = r.nextPageToken;
      }
      const known = await seen(ids);
      const out: FetchedEmail[] = [];
      let at = Number(cursor);
      // the list is newest first
      const unseen = ids.reverse().filter((x) => !known.has(x));
      for (const id of unseen.slice(0, limit)) {
        const meta = await api<Meta>(`messages/${id}?format=minimal`);
        if (!meta) continue;
        const received = Number(meta.internalDate);
        // mail from before connecting is never read
        if (received < Number(cursor) - 120_000) continue;
        let raw: Buffer;
        if ((meta.sizeEstimate ?? 0) > 2_000_000) {
          // big attachments: the headers and Gmail's preview are enough
          const full = await api<Meta>(`messages/${id}?format=metadata`);
          raw = Buffer.from(`${(full?.payload?.headers ?? []).filter((h) => !/^content-/i.test(h.name)).map((h) => `${h.name}: ${h.value}`).join("\r\n")}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${full?.snippet ?? ""}`);
        } else {
          raw = Buffer.from((await api<Meta>(`messages/${id}?format=raw`))?.raw ?? "", "base64url");
        }
        // with more waiting, move the window past what is done, so that skipped mail can't hold it back
        at = Math.max(at, unseen.length > limit ? received + 120_000 : received);
        out.push({ remoteId: id, threadId: meta.threadId ?? null, raw, receivedAt: new Date(received), cursor: String(at) });
      }
      return out;
    },
    async send(mail) {
      await api("messages/send", { raw: mail.raw.toString("base64url"), ...(mail.threadId ? { threadId: mail.threadId } : {}) });
    },
    async trash(remoteId) {
      await api(`messages/${encodeURIComponent(remoteId)}/trash`, {});
    },
    async close() {},
  };
}

export type ParsedEmail = {
  fromAddress: string; fromName: string | null; replyTo: string | null; subject: string; body: string; messageId: string | null;
  /** Mailing list or bulk mail */
  bulk: boolean;
  /** Sent by a machine: never answered automatically */
  automated: boolean;
  /** One of this platform's own emails to the owner */
  ours: boolean;
};

const BODY_LIMIT = 8000;
const address = (a: AddressObject | AddressObject[] | undefined) => (Array.isArray(a) ? a[0] : a)?.value[0];

/** Drops the quoted earlier mail under a reply, unless that would leave nothing. */
export function withoutQuotes(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const cut = lines.findIndex((l) => /^(-{2,}\s*Original Message|On .{4,100} wrote:$|.{4,100}(kirjoitti|skrev|كتب)\s*:$)/i.test(l.trim()));
  const kept = (cut < 0 ? lines : lines.slice(0, cut)).filter((l) => !l.startsWith(">")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return kept || text.trim();
}

export async function parseEmail(raw: Buffer): Promise<ParsedEmail | null> {
  const m = await simpleParser(raw, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true, maxHtmlLengthToParse: 500_000 });
  const from = address(m.from);
  if (!from?.address || !from.address.includes("@")) return null;
  const header = (name: string) => String(m.headers.get(name) ?? "").toLowerCase();
  const replyTo = address(m.replyTo)?.address?.toLowerCase() ?? null;
  const fromAddress = from.address.toLowerCase();
  // mailparser folds all List-* headers into "list"
  const bulk = m.headers.has("list") || /bulk|list|junk/.test(header("precedence"));
  const noReply = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?)([+._-].*)?@/.test(fromAddress);
  const autoSubmitted = m.headers.has("auto-submitted") && header("auto-submitted") !== "no";
  return {
    fromAddress, fromName: from.name?.trim().slice(0, 100) || null, replyTo,
    subject: (m.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
    body: withoutQuotes(m.text ?? "").slice(0, BODY_LIMIT),
    messageId: m.messageId?.slice(0, 500) ?? null,
    bulk,
    // a website's contact form comes from a no-reply address, with the person in Reply-To
    automated: bulk || autoSubmitted || (noReply && (!replyTo || replyTo === fromAddress)),
    ours: m.headers.has("x-wakeelak-notice"),
  };
}
