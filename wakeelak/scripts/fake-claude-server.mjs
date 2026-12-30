/**
 * Local server that imitates the Claude Messages API with simple rules, for demos and tests without an API key.
 * It is not AI: it understands a few phrases in Finnish, Swedish, English and Arabic and answers in the customer's language
 * (or the business's language from the system prompt). It searches the knowledge for any question, hands over to staff
 * for words like "staff"/"henkilö"/"personal"/«موظف», books on "book … tomorrow at 17:00 my name is …"
 * ("varaa … huomenna klo 17:00 nimeni on …", "boka … imorgon kl 17:00 jag heter …"), lists and cancels
 * appointments, lists invoices ("how much do I owe?", "laskut", "fakturor") and records payments ("I paid", "maksoin", "betalat").
 * For the email assistant it also sorts mail by a few words (spam, newsletter, supplier; anything else is a customer),
 * and for voice writing it turns the instruction into a simple draft.
 *
 *   node scripts/fake-claude-server.mjs            (listens on port 4010)
 *   ANTHROPIC_BASE_URL=http://localhost:4010 ANTHROPIC_API_KEY=fake npm run worker
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4010);
let n = 0;

const L = {
  fi: {
    hello: "Hei! Miten voin auttaa?", handed: "Kiitos! Välitin viestisi henkilökunnalle, ja sinulle vastataan pian.",
    booked: "Aikasi on varattu ✅", free: "Vapaat ajat", noFree: "Valitettavasti vapaita aikoja ei ole.", notFree: "Aika ei ole vapaana. Valitse toinen aika.",
    noAppts: "Sinulla ei ole tulevia aikoja.", appts: "Aikasi:", cancelled: "Aikasi on peruttu. Toivottavasti nähdään pian!",
    noInv: "Sinulla ei ole avoimia laskuja.", inv: "Laskusi:", paid: "Kiitos! Merkitsin, että olet maksanut. Yritys tarkistaa maksun ja vahvistaa sen sinulle.",
  },
  sv: {
    hello: "Hej! Hur kan jag hjälpa dig?", handed: "Tack! Jag har skickat ditt meddelande till personalen, och du får svar snart.",
    booked: "Din tid är bokad ✅", free: "Lediga tider", noFree: "Tyvärr finns det inga lediga tider.", notFree: "Tiden är inte ledig. Välj en annan tid.",
    noAppts: "Du har inga kommande tider.", appts: "Dina tider:", cancelled: "Din tid är avbokad. Hoppas vi ses snart!",
    noInv: "Du har inga obetalda fakturor.", inv: "Dina fakturor:", paid: "Tack! Jag har noterat att du har betalat. Företaget kontrollerar betalningen och bekräftar den.",
  },
  en: {
    hello: "Hi! How can I help you?", handed: "Thanks! I've passed your message to a member of staff, who will reply soon.",
    booked: "Your appointment is booked ✅", free: "Free times", noFree: "Sorry, there are no free times.", notFree: "That time isn't free. Please pick another.",
    noAppts: "You have no upcoming appointments.", appts: "Your appointments:", cancelled: "Your appointment is cancelled. Hope to see you soon!",
    noInv: "You have no unpaid invoices.", inv: "Your invoices:", paid: "Thank you! I've noted that you paid. The business will check the payment and confirm.",
  },
  ar: {
    hello: "أهلاً وسهلاً! كيف أقدر أساعدك؟", handed: "شكراً لك، حوّلت رسالتك لأحد الموظفين وسيرد عليك قريباً.",
    booked: "تم حجز موعدك ✅", free: "الأوقات المتاحة", noFree: "للأسف لا توجد أوقات متاحة.", notFree: "هذا الوقت غير متاح. اختر وقتاً آخر.",
    noAppts: "ليس لديك مواعيد قادمة.", appts: "مواعيدك:", cancelled: "تم إلغاء موعدك. نتمنى نشوفك قريباً.",
    noInv: "ليس عليك أي مستحقات حالياً.", inv: "فواتيرك:", paid: "شكراً لك! سجّلت أنك دفعت، وسيتحقق المحل من وصول المبلغ ويؤكد لك.",
  },
};

const HANDOFF = [
  [/شكو|زعلان|سيئ|غاضب|valitus|valitan|vihainen|huono|klagom|arg\b|dålig|complain|angry|terrible/i, "complaint", "Customer is complaining"],
  [/استرجاع|استرداد|ارجاع فلوس|أسترجع|hyvitys|rahat takaisin|återbetal|pengarna tillbaka|refund|money back/i, "refund", "Customer asks for a refund"],
  [/موظف|شخص|انسان|إنسان|ihmisen|ihminen|henkilö|työntekijä|människa|personal|person\b|human|staff/i, "customer_request", "Customer asks to talk to staff"],
];
const PAID = /دفعت|حولت|حوّلت|سددت|maksoin|maksanut|betalat|betalade|betalt|\bi paid|have paid|already paid/i;
const INVOICES = /كم علي|فاتورت|فواتير|مستحقات|lasku|paljonko olen velkaa|faktur|invoice|how much do i owe|\bowe\b/i;
const MY_APPTS = /مواعيدي|موعدي|aikani|varaukseni|varaus|mina tider|min tid|min bokning|my appointment|my booking/i;
const CANCEL = /ألغ|الغ|peru|avboka|avbok|cancel/i;
const BOOK = /احجز|أحجز|حجز|varaa|varata|varaan|haluaisin ajan|boka|\bbook/i;
const GREETING = /^\s*(مرحبا|السلام|هلا|اهلا|أهلا|hei|moi|terve|päivää|hej|hallå|tjena|hello|hi|hey)\b/i;

function textOf(content) {
  if (typeof content === "string") return content;
  return content.map((b) => b.text ?? (typeof b.content === "string" ? b.content : "")).join(" ");
}
const isText = (m) => m.role === "user" && (typeof m.content === "string" || m.content.every((b) => b.type === "text"));
const systemText = (system) => (Array.isArray(system) ? system.map((b) => b.text).join("\n") : String(system ?? ""));

/** The customer's language, or the business's language named in the system prompt. */
function langOf(q, system) {
  if (/[\u0600-\u06FF]/.test(q)) return "ar";
  if (/\b(hej|jag|imorgon|morgon|boka|tack|vad|var ligger|har ni|kan jag|betalat|tider|faktur|avboka|och)\b|å/i.test(q)) return "sv";
  if (/[äö]|\b(hei|moi|kiitos|huomenna|tänään|varaa|missä|onko|voinko|laskut?|maksoin|aikani|peru)\b/i.test(q)) return "fi";
  if (/\b(hello|hi|the|my|book|tomorrow|today|please|where|what|how|invoice|paid|cancel|appointment|do you)\b/i.test(q)) return "en";
  const m = systemText(system).match(/If you can't tell, reply in (\w+)\./);
  return { Finnish: "fi", Swedish: "sv", English: "en", Arabic: "ar" }[m?.[1]] ?? "en";
}

/** Today in the business's time zone, from the "today is YYYY-MM-DD" system message. */
function dateFrom(msgs, offsetDays) {
  const sys = msgs.filter((m) => m.role === "system").map((m) => textOf(m.content)).join(" ");
  const today = (sys.match(/today is (\d{4}-\d{2}-\d{2})/) ?? [])[1] ?? new Date().toISOString().slice(0, 10);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

const INTL = { fi: "fi-FI", sv: "sv-FI", en: "en-GB", ar: "ar-u-nu-latn" };
/** "Friday 25 December 2026-12-25 at 13:00" (English tool result) → the date and time in the customer's language */
function localWhen(when, lang) {
  const m = when.match(/(\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2})/);
  if (!m) return when;
  const day = new Intl.DateTimeFormat(INTL[lang], { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${m[1]}T12:00:00Z`));
  return `${day} ${m[2]}`;
}

/** The business's services from the system prompt: lines "- Name: price …" */
function servicesFrom(system) {
  return [...systemText(system).matchAll(/^- (.+?): [\d.,]+ /gm)].map((m) => m[1]).sort((a, b) => b.length - a.length);
}

function bookingIntent(q, body, msgs) {
  if (!BOOK.test(q)) return null;
  const service = servicesFrom(body.system).find((s) => q.toLowerCase().includes(s.toLowerCase()));
  if (!service) return null;
  const date = /اليوم|tänään|idag|today/i.test(q) ? dateFrom(msgs, 0) : dateFrom(msgs, 1);
  const t = q.match(/(\d{1,2})[:.](\d{2})/);
  const name = (q.match(/(?:اسمي|الاسم|nimeni on|jag heter|mitt namn är|my name is|name is)\s+([^\s,.!]+)/i) ?? [])[1] ?? "";
  if (!t) return { tool: ["check_availability", { service, date }] };
  return { tool: ["book_appointment", { service, date, time: `${t[1].padStart(2, "0")}:${t[2]}`, customer_name: name }] };
}

/** The email sorting request (structured output). */
function sortMail(body) {
  const mail = textOf(body.messages.at(-1).content);
  const category = /lottery|you won|prize|voitit|viagra|ربحت/i.test(mail) ? "spam"
    : /unsubscribe|newsletter|offer|tarjous|عرض خاص/i.test(mail) ? "newsletter"
    : /supplier|toimittaja|leverantör|مورد/i.test(mail) ? "personal" : "customer";
  const subject = mail.match(/^Subject: (.*)$/m)?.[1] ?? "";
  return { text: JSON.stringify({ category, summary: `${category}: ${subject}`.slice(0, 120) }) };
}

/** The voice writing request: the owner's words as a draft, addressed to the name after "to"/"لـ". */
function composeDraft(body) {
  const said = textOf(body.messages.at(-1).content);
  const recipient = (said.match(/(?:اكتب|أرسل)\s+ل([\u0621-\u064A]+)/) ?? said.match(/\b(?:to|tell)\s+([A-Z][a-z]+)/))?.[1] ?? "";
  return { text: JSON.stringify({ recipient, subject: "موعد جديد", body: `مرحباً ${recipient}،\n\n${said}\n\nمع التحية` }) };
}

function decide(body) {
  const all = body.messages;
  const msgs = all.filter((m) => m.role !== "system");
  const last = msgs.at(-1);
  const q = textOf([...msgs].reverse().find(isText)?.content ?? "");
  const lang = langOf(q, body.system);
  const T = L[lang];
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === "tool_result") : [];
  if (results.length) {
    const prev = msgs.at(-2).content.find((b) => b.type === "tool_use");
    const out = textOf(results[0].content);
    switch (prev?.name) {
      case "handoff_to_human": return { text: T.handed };
      case "check_availability": {
        if (/^No free times/.test(out)) return { text: T.noFree };
        const times = out.slice(out.lastIndexOf("): ") + 3).replace(/\.$/, "");
        return { text: `${T.free}: ${times}` };
      }
      case "book_appointment": {
        // approval mode: the tool only prepares the booking
        if (out.startsWith("Prepared")) return { text: T.booked };
        if (!out.startsWith("Booked")) return { text: T.notFree };
        const get = (k) => (out.match(new RegExp(`^${k}: (.+)$`, "m")) ?? [])[1];
        return { text: [T.booked, get("Service"), localWhen(get("Time") ?? "", lang), get("With")].filter(Boolean).join("\n") };
      }
      case "list_my_appointments": {
        const id = (out.match(/Booking id: ([0-9a-f-]{36})/) ?? [])[1];
        if (CANCEL.test(q) && id) return { tool: ["cancel_appointment", { appointment_id: id }] };
        const lines = out.split("\n").map((l) => l.replace(/Booking id: [0-9a-f-]{36} \| /, "").replace(/\| [^|]*?(\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2})/, (_, d, t) => `| ${localWhen(`${d} at ${t}`, lang)}`));
        return { text: out.startsWith("This customer has no") ? T.noAppts : `${T.appts}\n${lines.join("\n")}` };
      }
      case "cancel_appointment": return { text: /^(The appointment was cancelled|Prepared)/.test(out) ? T.cancelled : out };
      case "list_my_invoices": {
        const num = (out.match(/Invoice number (\S+)/) ?? [])[1];
        if (PAID.test(q)) {
          if (!num) return { tool: ["handoff_to_human", { reason: "payment_claim", summary: "Customer says they paid but has no open invoice" }] };
          return { tool: ["report_payment", { invoice_number: num, note: q.slice(0, 200) }] };
        }
        return { text: out.startsWith("This customer has no") ? T.noInv : `${T.inv}\n${out}` };
      }
      case "report_payment": return { text: /^(Recorded|A payment)/.test(out) ? T.paid : out };
    }
    if (out.startsWith("No results")) return { tool: ["handoff_to_human", { reason: "unknown", summary: "A question the business's information doesn't answer" }] };
    const first = out.split("\n\n")[0].replace(/^\[1\]\s*/, "").split("\n").at(-1);
    return { text: `${first}` };
  }
  const booking = bookingIntent(q, body, all);
  if (booking) return booking;
  if (PAID.test(q) || INVOICES.test(q)) return { tool: ["list_my_invoices", {}] };
  if (MY_APPTS.test(q) || CANCEL.test(q)) return { tool: ["list_my_appointments", {}] };
  for (const [re, reason, summary] of HANDOFF) if (re.test(q)) return { tool: ["handoff_to_human", { reason, summary }] };
  if (GREETING.test(q) && q.trim().split(/\s+/).length <= 3) return { text: T.hello };
  return { tool: ["search_knowledge", { query: q.slice(0, 100) }] };
}

createServer((req, res) => {
  if (req.method !== "POST" || !req.url.startsWith("/v1/messages")) { res.writeHead(404).end(); return; }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw);
    const format = body.output_config?.format;
    const d = !format ? decide(body) : format.schema?.properties?.recipient ? composeDraft(body) : sortMail(body);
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
