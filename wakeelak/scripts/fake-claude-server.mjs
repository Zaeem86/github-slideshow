/**
 * خادم محلي يقلّد Claude Messages API بقواعد بسيطة، للتجربة والاختبار بدون مفتاح API.
 * ليس ذكاءً اصطناعياً: يبحث في المعرفة عند أي سؤال، ويحوّل لموظف عند كلمات مثل «موظف» أو «شكوى»،
 * ويحجز عند «احجز … بكرة الساعة 17:00 اسمي …»، ويعرض «مواعيدي»، ويلغي عند «ألغي موعدي»،
 * ويعرض الفواتير عند «كم علي؟»، ويسجل الدفع عند «حولت المبلغ».
 *
 *   node scripts/fake-claude-server.mjs            (يستمع على المنفذ 4010)
 *   ANTHROPIC_BASE_URL=http://localhost:4010 ANTHROPIC_API_KEY=fake npm run worker
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4010);
let n = 0;

const HANDOFF = [
  [/شكو|زعلان|سيئ|غاضب/, "complaint", "العميل يشتكي"],
  [/استرجاع|استرداد|ارجاع فلوس|أسترجع/, "refund", "العميل يطلب استرداد مبلغ"],
  [/موظف|شخص|انسان|إنسان/, "customer_request", "العميل يطلب التحدث مع موظف"],
];

function textOf(content) {
  if (typeof content === "string") return content;
  return content.map((b) => b.text ?? (typeof b.content === "string" ? b.content : "")).join(" ");
}

const PAID = /دفعت|حولت|حوّلت|سددت/;
const isText = (m) => m.role === "user" && (typeof m.content === "string" || m.content.every((b) => b.type === "text"));

/** اليوم والغد بتوقيت الرياض */
function riyadhDate(offsetDays = 0) {
  const d = new Date(Date.now() + 3 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}

/** خدمات المحل من تعليمات النظام: سطور «- الاسم: السعر …» */
function servicesFrom(system) {
  const text = Array.isArray(system) ? system.map((b) => b.text).join("\n") : String(system ?? "");
  return [...text.matchAll(/^- (.+?): [\d.,]+ /gm)].map((m) => m[1]).sort((a, b) => b.length - a.length);
}

function bookingIntent(q, system) {
  if (!/احجز|أحجز|حجز/.test(q)) return null;
  const service = servicesFrom(system).find((s) => q.includes(s));
  if (!service) return null;
  const date = /بكر[هة]|غد/.test(q) ? riyadhDate(1) : /اليوم/.test(q) ? riyadhDate(0) : riyadhDate(1);
  const t = q.match(/(\d{1,2}):(\d{2})/);
  const name = (q.match(/(?:اسمي|الاسم)\s+(\S+)/) ?? [])[1] ?? "";
  if (!t) return { tool: ["check_availability", { service, date }] };
  return { tool: ["book_appointment", { service, date, time: `${t[1].padStart(2, "0")}:${t[2]}`, customer_name: name }] };
}

function decide(body) {
  const msgs = body.messages.filter((m) => m.role !== "system");
  const last = msgs.at(-1);
  const q = textOf([...msgs].reverse().find(isText)?.content ?? "");
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === "tool_result") : [];
  if (results.length) {
    const prev = msgs.at(-2).content.find((b) => b.type === "tool_use");
    const out = textOf(results[0].content);
    switch (prev?.name) {
      case "handoff_to_human": return { text: "شكراً لك، حوّلت رسالتك لأحد الموظفين وسيرد عليك قريباً." };
      case "check_availability": return { text: out };
      case "book_appointment":
        return { text: out.startsWith("تم الحجز") ? `تم حجز موعدك ✅\n${out.split("\n").filter((l) => /^(الخدمة|الموعد|مع):/.test(l)).join("\n")}` : out };
      case "list_my_appointments": {
        const id = (out.match(/رقم الحجز: ([0-9a-f-]{36})/) ?? [])[1];
        if (/ألغ|الغ/.test(q) && id) return { tool: ["cancel_appointment", { appointment_id: id }] };
        return { text: out.startsWith("لا توجد") ? "ليس لديك مواعيد قادمة." : `مواعيدك:\n${out.replace(/رقم الحجز: [0-9a-f-]{36} \| /g, "")}` };
      }
      case "cancel_appointment": return { text: out.startsWith("تم") ? "تم إلغاء موعدك. نتمنى نشوفك قريباً." : out };
      case "list_my_invoices": {
        const num = (out.match(/فاتورة رقم (\S+)/) ?? [])[1];
        if (PAID.test(q)) {
          if (!num) return { tool: ["handoff_to_human", { reason: "payment_claim", summary: "العميل يقول إنه دفع ولا توجد له فاتورة مفتوحة" }] };
          return { tool: ["report_payment", { invoice_number: num, note: q.slice(0, 200) }] };
        }
        return { text: out.startsWith("لا توجد") ? "ليس عليك أي مستحقات حالياً." : `فواتيرك:\n${out}` };
      }
      case "report_payment": return { text: out.startsWith("سُجّل") || out.startsWith("سبق") ? "شكراً لك! سجّلت أنك دفعت، وسيتحقق المحل من وصول المبلغ ويؤكد لك." : out };
    }
    if (out.startsWith("لا توجد نتائج")) return { tool: ["handoff_to_human", { reason: "unknown", summary: "سؤال لا جواب له في معلومات المحل" }] };
    const first = out.split("\n\n")[0].replace(/^\[1\]\s*/, "").split("\n").at(-1);
    return { text: `${first}` };
  }
  const booking = bookingIntent(q, body.system);
  if (booking) return booking;
  if (PAID.test(q) || /كم علي|فاتورت|فواتير|مستحقات/.test(q)) return { tool: ["list_my_invoices", {}] };
  if (/مواعيدي|موعدي/.test(q) || /ألغ|الغ/.test(q)) return { tool: ["list_my_appointments", {}] };
  for (const [re, reason, summary] of HANDOFF) if (re.test(q)) return { tool: ["handoff_to_human", { reason, summary }] };
  if (/^\s*(مرحبا|السلام|هلا|اهلا|أهلا)/.test(q)) return { text: "أهلاً وسهلاً! كيف أقدر أساعدك؟" };
  return { tool: ["search_knowledge", { query: q.slice(0, 100) }] };
}

createServer((req, res) => {
  if (req.method !== "POST" || !req.url.startsWith("/v1/messages")) { res.writeHead(404).end(); return; }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw);
    const d = decide(body);
    const id = `msg_fake_${++n}`;
    const content = d.tool
      ? [{ type: "tool_use", id: `toolu_fake_${n}`, name: d.tool[0], input: d.tool[1] }]
      : [{ type: "text", text: d.text }];
    const msg = {
      id, type: "message", role: "assistant", model: body.model, content,
      stop_reason: d.tool ? "tool_use" : "end_turn", stop_sequence: null, stop_details: null,
      usage: { input_tokens: 500, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    };
    setTimeout(() => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(msg)); }, 300);
  });
}).listen(PORT, () => console.log(`fake Claude API on http://localhost:${PORT}`));
