/**
 * WhatsApp Cloud API: التحقق من توقيع Webhook، قراءة الرسائل الواردة، والإرسال.
 * عنوان الـ API قابل للتغيير (WHATSAPP_API_URL) للتجربة مع خادم محلي.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const graphBase = () => process.env.WHATSAPP_API_URL ?? `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION ?? "v23.0"}`;

export class WhatsAppError extends Error {
  constructor(message: string, public code?: number, public status?: number) { super(message); }
}

/** يتحقق من X-Hub-Signature-256 (HMAC-SHA256 للجسم الخام بسر تطبيق Meta). */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export type InboundMessage = { phoneNumberId: string; from: string; name: string | null; wamid: string; text: string; timestamp: Date };
export type StatusUpdate = { wamid: string; status: string; error: string | null };

const NON_TEXT: Record<string, string> = {
  image: "[Customer sent a photo]", audio: "[Customer sent a voice message]", video: "[Customer sent a video]",
  document: "[Customer sent a file]", sticker: "[Customer sent a sticker]", location: "[Customer sent a location]", contacts: "[Customer sent a contact]",
};

type Obj = Record<string, unknown>;
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

/** Extracts messages and delivery updates from a webhook body. Ignores anything unknown. */
export function parseWebhook(body: unknown): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(entry.changes)) {
      const value = obj(change.value);
      const phoneNumberId = String(obj(value.metadata).phone_number_id ?? "");
      if (!phoneNumberId) continue;
      const names = new Map(arr(value.contacts).map((c) => [String(c.wa_id), String(obj(c.profile).name ?? "") || null]));
      for (const m of arr(value.messages)) {
        const type = String(m.type ?? "");
        const text = type === "text" ? String(obj(m.text).body ?? "")
          : type === "button" ? String(obj(m.button).text ?? "")
          : type === "interactive" ? String(obj(obj(m.interactive).button_reply).title ?? obj(obj(m.interactive).list_reply).title ?? "")
          : NON_TEXT[type] ?? `[Message of type ${type}]`;
        const from = String(m.from ?? "");
        if (!from || !m.id || !text.trim()) continue;
        messages.push({ phoneNumberId, from, name: names.get(from) ?? null, wamid: String(m.id), text: text.slice(0, 4000), timestamp: new Date(Number(m.timestamp ?? 0) * 1000 || Date.now()) });
      }
      for (const s of arr(value.statuses)) {
        const err = arr(s.errors)[0];
        statuses.push({ wamid: String(s.id), status: String(s.status), error: err ? `${err.code ?? ""} ${err.title ?? err.message ?? ""}`.trim() : null });
      }
    }
  }
  return { messages, statuses };
}

export type WaChannel = { phoneNumberId: string; token: string };

/** ما يحتاجه النظام من واتساب. قابل للاستبدال في الاختبارات. */
export interface WhatsAppSender {
  sendText(ch: WaChannel, to: string, text: string): Promise<string>;
  sendTemplate(ch: WaChannel, to: string, name: string, language: string, params: string[]): Promise<string>;
}

async function graph(ch: WaChannel, path: string, init?: RequestInit): Promise<Obj> {
  const res = await fetch(`${graphBase()}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${ch.token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  const data = obj(await res.json().catch(() => ({})));
  if (!res.ok) {
    const e = obj(data.error);
    throw new WhatsAppError(String(e.message ?? `HTTP ${res.status}`), Number(e.code) || undefined, res.status);
  }
  return data;
}

const digits = (phone: string) => phone.replace(/[^0-9]/g, "");

async function send(ch: WaChannel, payload: Obj): Promise<string> {
  const data = await graph(ch, `${encodeURIComponent(ch.phoneNumberId)}/messages`, { method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", ...payload }) });
  const id = arr(data.messages)[0]?.id;
  if (!id) throw new WhatsAppError("WhatsApp returned no message id");
  return String(id);
}

export const graphSender: WhatsAppSender = {
  sendText: (ch, to, text) => send(ch, { to: digits(to), type: "text", text: { body: text, preview_url: false } }),
  sendTemplate: (ch, to, name, language, params) => send(ch, {
    to: digits(to), type: "template",
    template: { name, language: { code: language }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
  }),
};

/** يتحقق من الرمز ورقم الهاتف، ويعيد الرقم المعروض. */
export async function checkPhoneNumber(ch: WaChannel): Promise<string> {
  const data = await graph(ch, `${encodeURIComponent(ch.phoneNumberId)}?fields=display_phone_number,verified_name`);
  return String(data.display_phone_number ?? ch.phoneNumberId);
}

/** «9665…» أو «05…» ← «+9665…» */
export function toE164(raw: string): string {
  const d = digits(raw);
  return d ? `+${d}` : raw;
}
