/**
 * Demo data: a salon with an owner, a staff member, services, customers, appointments and invoices.
 * SEED_LOCALE picks the language and country of the demo business: fi (default, a salon in Helsinki), sv, en or ar.
 * Login: demo@wakeelak.test / demo12345  (staff member: sara@wakeelak.test / demo12345)
 */
import { eq, sql } from "drizzle-orm";
import { db, pool } from "./index";
import * as s from "./schema";
import { hashPassword } from "./password";
import { normalizeArabic } from "./arabic";

type Demo = {
  business: { name: string; type: string; timezone: string; currency: string; phone: string; locale: string };
  owner: string; staff: string;
  services: [string, number, number][]; // name, price (minor units), minutes
  knowledge: { title: string; text: string }[];
  customers: [string, string][];
  claim: { message: string; summary: string };
};

const FI_SERVICES: [string, number, number][] = [["Hiustenleikkaus", 4500, 30], ["Leikkaus ja föönaus", 6500, 60], ["Ammoniakiton värjäys", 12000, 120], ["Keratiinihoito", 18000, 150]];
const DEMOS: Record<string, Demo> = {
  fi: {
    business: { name: "Kampaamo Kosketus", type: "Kampaamo", timezone: "Europe/Helsinki", currency: "EUR", phone: "+358401234567", locale: "fi" },
    owner: "Mona Virtanen", staff: "Sara",
    services: FI_SERVICES,
    knowledge: [
      { title: "Missä sijaitsette?", text: "Olemme Kalliossa osoitteessa Helsinginkatu 12, 00500 Helsinki. Lähin raitiovaunupysäkki on Helsinginkatu, ja pihalla on kaksi asiakaspaikkaa." },
      { title: "Maksutavat", text: "Voit maksaa kortilla, MobilePaylla, lähimaksulla tai käteisellä." },
      { title: "Peruutusehdot", text: "Ajan voi perua tai siirtää maksutta viimeistään 6 tuntia ennen varattua aikaa." },
    ],
    customers: [["Noora Laine", "+358401000201"], ["Riikka Mäkinen", "+358401000202"], ["Henna Korhonen", "+358401000203"], ["Rakennus Koskinen Oy", "+358401000204"], ["Kahvila Kulma", "+358401000205"]],
    claim: { message: "Maksoin sen eilen tilisiirrolla", summary: "Asiakas kertoo maksaneensa laskun 1042 tilisiirrolla" },
  },
  sv: {
    business: { name: "Salong Kosketus", type: "Frisörsalong", timezone: "Europe/Helsinki", currency: "EUR", phone: "+358401234567", locale: "sv" },
    owner: "Mona Lindqvist", staff: "Sara",
    services: [["Klippning", 4500, 30], ["Klippning och föning", 6500, 60], ["Ammoniakfri färgning", 12000, 120], ["Keratinbehandling", 18000, 150]],
    knowledge: [
      { title: "Var ligger ni?", text: "Vi finns på Helsingegatan 12, 00500 Helsingfors. Närmaste spårvagnshållplats är Helsingegatan, och på gården finns två kundplatser." },
      { title: "Betalningssätt", text: "Du kan betala med kort, MobilePay, kontaktlöst eller kontant." },
      { title: "Avbokning", text: "Du kan avboka eller flytta din tid kostnadsfritt senast 6 timmar före den bokade tiden." },
    ],
    customers: [["Nora Holm", "+358401000201"], ["Rebecka Sjöberg", "+358401000202"], ["Hanna Ek", "+358401000203"], ["Bygg Koskinen Ab", "+358401000204"], ["Café Hörnan", "+358401000205"]],
    claim: { message: "Jag betalade den i går med banköverföring", summary: "Kunden säger att faktura 1042 är betald med banköverföring" },
  },
  en: {
    business: { name: "Kosketus Hair Studio", type: "Hair salon", timezone: "Europe/Helsinki", currency: "EUR", phone: "+358401234567", locale: "en" },
    owner: "Mona Virtanen", staff: "Sara",
    services: [["Haircut", 4500, 30], ["Cut and blow-dry", 6500, 60], ["Ammonia-free colour", 12000, 120], ["Keratin treatment", 18000, 150]],
    knowledge: [
      { title: "Where are you located?", text: "We're at Helsinginkatu 12, 00500 Helsinki. The nearest tram stop is Helsinginkatu, and there are two customer parking spaces in the yard." },
      { title: "Payment methods", text: "You can pay by card, MobilePay, contactless or cash." },
      { title: "Cancellation policy", text: "You can cancel or move your appointment free of charge up to 6 hours before it." },
    ],
    customers: [["Noora Laine", "+358401000201"], ["Riikka Mäkinen", "+358401000202"], ["Henna Korhonen", "+358401000203"], ["Koskinen Construction Ltd", "+358401000204"], ["Corner Café", "+358401000205"]],
    claim: { message: "I paid it yesterday by bank transfer", summary: "Customer says they paid invoice 1042 by bank transfer" },
  },
  ar: {
    business: { name: "صالون لمسة", type: "صالون تجميل", timezone: "Asia/Riyadh", currency: "SAR", phone: "+966555000111", locale: "ar" },
    owner: "منى العتيبي", staff: "سارة",
    services: [["قص شعر", 6000, 30], ["قص وسشوار", 9000, 60], ["صبغة بدون أمونيا", 25000, 120], ["بروتين", 40000, 150]],
    knowledge: [
      { title: "وين موقعكم؟", text: "نحن في حي النرجس، شارع الأمير سعود، بجانب صيدلية النهدي، ويوجد مواقف أمام المحل." },
      { title: "طرق الدفع", text: "نقبل الدفع نقداً وبالبطاقة ومدى وApple Pay." },
      { title: "سياسة الإلغاء", text: "يمكن إلغاء الموعد أو تغييره مجاناً قبل 6 ساعات من وقته." },
    ],
    customers: [["نورة", "+966555000201"], ["ريم", "+966555000202"], ["هند", "+966555000203"], ["خالد للمقاولات", "+966555000204"], ["مقهى الركن", "+966555000205"]],
    claim: { message: "دفعتها أمس بالتحويل البنكي", summary: "العميل يقول إنه دفع فاتورة 1042 بالتحويل" },
  },
};

const demo = DEMOS[process.env.SEED_LOCALE ?? "fi"] ?? DEMOS.fi;
const ARABIC = demo.business.locale === "ar";

/** Offset of a time zone from UTC at the given moment, in minutes (handles summer time). */
function tzOffsetMin(tz: string, at: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000;
}

const existing = await db.select().from(s.users).where(eq(sql`lower(${s.users.email})`, "demo@wakeelak.test"));
if (existing.length) {
  console.log("Demo data already exists");
  await pool.end();
  process.exit(0);
}

const pw = await hashPassword("demo12345");
await db.transaction(async (tx) => {
  const [biz] = await tx.insert(s.businesses).values(demo.business).returning();
  const B = biz.id;
  const [owner, sara] = await tx.insert(s.users).values([
    { businessId: B, name: demo.owner, email: "demo@wakeelak.test", passwordHash: pw, role: "owner" },
    { businessId: B, name: demo.staff, email: "sara@wakeelak.test", passwordHash: pw, role: "staff" },
  ]).returning();

  const svc = await tx.insert(s.services).values(demo.services.map(([name, priceMinor, durationMin]) => ({ businessId: B, name, priceMinor, durationMin }))).returning();

  // Information the agent answers from (knowledge base)
  await tx.insert(s.knowledgeChunks).values(demo.knowledge.map((k) => ({ businessId: B, ...k, searchText: normalizeArabic(`${k.title} ${k.text}`) })));

  // Opening hours: Mon–Fri 9–19 and Sat 10–16 in Finland; the Gulf demo keeps its Friday evening hours
  await tx.insert(s.businessHours).values(ARABIC
    ? [0, 1, 2, 3, 4, 6].map((d) => ({ businessId: B, weekday: d, opens: "10:00", closes: "22:00" })).concat([{ businessId: B, weekday: 5, opens: "16:00", closes: "23:00" }])
    : [1, 2, 3, 4, 5].map((d) => ({ businessId: B, weekday: d, opens: "09:00", closes: "19:00" })).concat([{ businessId: B, weekday: 6, opens: "10:00", closes: "16:00" }]),
  );

  const cust = await tx.insert(s.customers).values(demo.customers.map(([name, phone]) => ({ businessId: B, name, phone }))).returning();

  // Times in the business's time zone, whatever the server's time zone
  const tz = demo.business.timezone;
  const offset = tzOffsetMin(tz, new Date());
  const local = new Date(Date.now() + offset * 60000);
  const at = (h: number, m = 0, addDays = 0) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + addDays, h, m) - offset * 60000);
  const appt = (c: number, sv: number, h: number, m: number, status: "confirmed" | "pending") => ({
    businessId: B, customerId: cust[c].id, serviceId: svc[sv].id, staffId: sara.id, status,
    startsAt: at(h, m), endsAt: new Date(at(h, m).getTime() + svc[sv].durationMin * 60000),
  });
  await tx.insert(s.appointments).values([
    appt(0, 2, 10, 0, "confirmed"), appt(1, 1, 12, 30, "pending"), appt(2, 3, 15, 30, "confirmed"),
  ]);

  const k = ARABIC ? 1 : 0.4; // invoice sizes that look normal in each currency
  await tx.insert(s.invoices).values([
    { businessId: B, customerId: cust[3].id, number: "1042", amountMinor: Math.round(85000 * k), dueDate: at(12, 0, 2), status: "payment_claimed" },
    { businessId: B, customerId: cust[4].id, number: "1039", amountMinor: Math.round(120000 * k), dueDate: at(12, 0, -5), status: "open" },
    { businessId: B, customerId: cust[1].id, number: "1045", amountMinor: Math.round(32000 * k), dueDate: at(12, 0, 6), status: "open" },
  ]);

  const [conv] = await tx.insert(s.conversations).values({ businessId: B, customerId: cust[3].id, status: "needs_human" }).returning();
  await tx.insert(s.messages).values([{ businessId: B, conversationId: conv.id, role: "customer", body: demo.claim.message }]);
  await tx.insert(s.handoffs).values({ businessId: B, conversationId: conv.id, reason: "payment_claim", summary: demo.claim.summary });
  void owner;
});

console.log(`Demo data added (${demo.business.name}): demo@wakeelak.test / demo12345`);
await pool.end();
