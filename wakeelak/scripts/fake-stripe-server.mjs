/**
 * خادم محلي يقلّد ما نستخدمه من Stripe، للتجربة بلا حساب:
 * Customers وCheckout وCustomer Portal وحذف الاشتراك، مع صفحة دفع وهمية ترسل
 * أحداث Webhook موقّعة بنفس طريقة Stripe إلى التطبيق.
 *
 *   STRIPE_WEBHOOK_SECRET=whsec_test WEBHOOK_URL=http://localhost:3100/api/webhooks/stripe node scripts/fake-stripe-server.mjs
 *   STRIPE_API_URL=http://localhost:4030   STRIPE_SECRET_KEY=sk_test_fake
 */
import crypto from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4030);
const SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_test";
const WEBHOOK = process.env.WEBHOOK_URL ?? "http://localhost:3000/api/webhooks/stripe";
const SELF = `http://localhost:${PORT}`;

let n = 0;
const id = (p) => `${p}_${Date.now().toString(36)}${++n}`;
const sessions = new Map();
const subs = new Map();
const log = [];

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const html = (res, body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Test Stripe</title><body style="font-family:system-ui;max-width:420px;margin:40px auto">${body}</body></html>`); };
const readBody = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });

async function send(type, object) {
  const payload = JSON.stringify({ id: id("evt"), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", SECRET).update(`${t}.${payload}`).digest("hex");
  const r = await fetch(WEBHOOK, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${sig}` }, body: payload });
  log.push({ webhook: type, status: r.status });
}

function subObject(s) {
  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  return { id: s.id, object: "subscription", customer: s.customer, status: s.status, metadata: s.metadata, items: { data: [{ price: { id: s.price }, current_period_end: end }] } };
}

createServer(async (req, res) => {
  const url = new URL(req.url, SELF);
  const p = url.pathname;
  if (p === "/_log") return json(res, 200, log);
  if (p === "/_reset") { log.length = 0; return json(res, 200, { ok: true }); }

  // صفحة الدفع الوهمية
  const pay = p.match(/^\/pay\/(cs_\w+)$/);
  if (pay) {
    const s = sessions.get(pay[1]);
    if (!s) return json(res, 404, {});
    if (req.method === "GET") return html(res, `<h1>Test payment</h1><p>Price: <b id="price">${s.price}</b></p><form method="post"><button id="pay">Pay now</button></form><a href="${s.cancel_url}">Cancel</a>`);
    const sub = { id: id("sub"), customer: s.customer, price: s.price, status: "active", metadata: s.metadata };
    subs.set(sub.id, sub);
    await send("checkout.session.completed", { id: s.id, object: "checkout.session", customer: s.customer, subscription: sub.id, client_reference_id: s.client_reference_id, metadata: s.metadata });
    await send("customer.subscription.created", subObject(sub));
    res.writeHead(303, { location: s.success_url }); return res.end();
  }
  // بوابة العميل الوهمية
  const portal = p.match(/^\/portal\/(cus_\w+)$/);
  if (portal) {
    const sub = [...subs.values()].find((x) => x.customer === portal[1] && x.status !== "canceled");
    if (req.method === "GET") return html(res, `<h1>Manage subscription</h1><p id="state">${sub ? `${sub.price} · ${sub.status}` : "No subscription"}</p>
      <form method="post"><input type="hidden" name="do" value="fail"><button id="fail">Simulate failed renewal</button></form>
      <form method="post"><input type="hidden" name="do" value="cancel"><button id="cancel">Cancel subscription now</button></form>
      <a id="back" href="${url.searchParams.get("return") ?? "/"}">Back</a>`);
    const form = new URLSearchParams(await readBody(req));
    if (sub && form.get("do") === "fail") { sub.status = "past_due"; await send("customer.subscription.updated", subObject(sub)); }
    if (sub && form.get("do") === "cancel") { sub.status = "canceled"; await send("customer.subscription.deleted", subObject(sub)); }
    res.writeHead(303, { location: req.url }); return res.end();
  }

  if (!(req.headers.authorization ?? "").startsWith("Bearer sk_test")) return json(res, 401, { error: { message: "Invalid API Key provided" } });
  const form = new URLSearchParams(req.method === "POST" ? await readBody(req) : "");
  log.push({ method: req.method, path: p });

  if (req.method === "POST" && p === "/v1/customers") return json(res, 200, { id: id("cus"), object: "customer", name: form.get("name"), email: form.get("email") });
  if (req.method === "POST" && p === "/v1/checkout/sessions") {
    const s = {
      id: id("cs"), customer: form.get("customer"), price: form.get("line_items[0][price]"), client_reference_id: form.get("client_reference_id"),
      success_url: form.get("success_url"), cancel_url: form.get("cancel_url"), metadata: { business_id: form.get("metadata[business_id]") },
    };
    if (!s.price) return json(res, 400, { error: { message: "Missing required param: line_items[0][price]." } });
    sessions.set(s.id, s);
    return json(res, 200, { id: s.id, object: "checkout.session", url: `${SELF}/pay/${s.id}` });
  }
  if (req.method === "POST" && p === "/v1/billing_portal/sessions") {
    return json(res, 200, { id: id("bps"), url: `${SELF}/portal/${form.get("customer")}?return=${encodeURIComponent(form.get("return_url") ?? "")}` });
  }
  const del = p.match(/^\/v1\/subscriptions\/(sub_\w+)$/);
  if (req.method === "DELETE" && del) {
    const sub = subs.get(del[1]);
    if (!sub) return json(res, 404, { error: { message: "No such subscription" } });
    sub.status = "canceled";
    return json(res, 200, subObject(sub));
  }
  json(res, 404, { error: { message: `Unrecognized request URL (${req.method}: ${p})` } });
}).listen(PORT, () => console.log(`fake Stripe on ${SELF} → webhooks to ${WEBHOOK}`));
