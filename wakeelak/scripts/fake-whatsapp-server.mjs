/**
 * خادم محلي يقلّد WhatsApp Cloud API (Graph) للتجربة بلا حساب Meta.
 * يسجّل الرسائل المرسلة ويعرضها على GET /_sent، ويقبل أي رمز يبدأ بـ fake-.
 *
 *   node scripts/fake-whatsapp-server.mjs     (المنفذ 4020)
 *   WHATSAPP_API_URL=http://localhost:4020
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4020);
const sent = [];
let n = 0;
const BOOT = Date.now().toString(36);

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_sent") return json(res, 200, sent);
  if (url.pathname === "/_reset") { sent.length = 0; return json(res, 200, { ok: true }); }
  const auth = req.headers.authorization ?? "";
  if (!auth.startsWith("Bearer fake-")) return json(res, 401, { error: { message: "Invalid OAuth access token", code: 190 } });
  const [, phoneId, action] = url.pathname.split("/");
  if (req.method === "GET" && phoneId && !action) {
    return json(res, 200, { id: phoneId, display_phone_number: "+966 55 123 4567", verified_name: "صالون تجريبي" });
  }
  if (req.method === "POST" && action === "messages") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const id = `wamid.fake.${BOOT}.${++n}`;
      sent.push({ id, phoneId, to: body.to, type: body.type, text: body.text?.body, template: body.template?.name, params: body.template?.components?.[0]?.parameters?.map((p) => p.text) });
      json(res, 200, { messaging_product: "whatsapp", contacts: [{ input: body.to, wa_id: body.to }], messages: [{ id }] });
    });
    return;
  }
  json(res, 404, { error: { message: "not found" } });
}).listen(PORT, () => console.log(`fake WhatsApp API on http://localhost:${PORT}`));
