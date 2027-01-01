/**
 * Webhook واتساب (Meta). عنوان واحد لكل المحلات؛ يُعرف المحل من phone_number_id.
 * GET: تحقق Meta عند إعداد الـ Webhook. POST: رسائل وتحديثات تسليم، موقّعة بسر التطبيق.
 */
import { applyStatus, parseWebhook, saveWhatsAppInbound, verifySignature } from "@wakeelak/channels";
import { enqueueInbound } from "@wakeelak/queue";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return new Response("whatsapp not configured", { status: 503 });
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), secret)) return new Response("bad signature", { status: 401 });

  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const { messages, statuses } = parseWebhook(body);

  for (const m of messages) {
    const saved = await saveWhatsAppInbound(m);
    if (saved && !saved.duplicate && saved.status === "bot") await enqueueInbound(saved.conversationId);
  }
  for (const s of statuses) await applyStatus(s);
  // نرد بسرعة دائماً؛ Meta تعيد إرسال أي Webhook لا يتلقى 200
  return new Response("ok", { status: 200 });
}
