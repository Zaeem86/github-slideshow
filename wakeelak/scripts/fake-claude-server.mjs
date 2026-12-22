/**
 * خادم محلي يقلّد Claude Messages API بقواعد بسيطة، للتجربة والاختبار بدون مفتاح API.
 * ليس ذكاءً اصطناعياً: يبحث في المعرفة عند أي سؤال، ويحوّل لموظف عند كلمات مثل «موظف» أو «شكوى».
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
  [/دفعت|حولت|حوّلت|تحويل/, "payment_claim", "العميل يقول إنه دفع"],
  [/موظف|شخص|انسان|إنسان/, "customer_request", "العميل يطلب التحدث مع موظف"],
  [/موعد|احجز|أحجز|حجز/, "customer_request", "العميل يريد حجز موعد"],
];

function textOf(content) {
  if (typeof content === "string") return content;
  return content.map((b) => b.text ?? (typeof b.content === "string" ? b.content : "")).join(" ");
}

function decide(body) {
  const msgs = body.messages.filter((m) => m.role !== "system");
  const last = msgs.at(-1);
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === "tool_result") : [];
  if (results.length) {
    const prev = msgs.at(-2).content.find((b) => b.type === "tool_use");
    if (prev?.name === "handoff_to_human") return { text: "شكراً لك، حوّلت رسالتك لأحد الموظفين وسيرد عليك قريباً." };
    const out = textOf(results[0].content);
    if (out.startsWith("لا توجد نتائج")) return { tool: ["handoff_to_human", { reason: "unknown", summary: "سؤال لا جواب له في معلومات المحل" }] };
    const first = out.split("\n\n")[0].replace(/^\[1\]\s*/, "").split("\n").at(-1);
    return { text: `${first}` };
  }
  const q = textOf(last.content);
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
