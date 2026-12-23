/**
 * بيانات تجريبية: محل «صالون لمسة» مع مالك وموظفة وخدمات وعملاء ومواعيد وفواتير.
 * الدخول: demo@wakeelak.test / demo12345  (والموظفة: sara@wakeelak.test / demo12345)
 */
import { eq, sql } from "drizzle-orm";
import { db, pool } from "./index";
import * as s from "./schema";
import { hashPassword } from "./password";
import { normalizeArabic } from "./arabic";

const existing = await db.select().from(s.users).where(eq(sql`lower(${s.users.email})`, "demo@wakeelak.test"));
if (existing.length) {
  console.log("البيانات التجريبية موجودة مسبقاً");
  await pool.end();
  process.exit(0);
}

const pw = await hashPassword("demo12345");
await db.transaction(async (tx) => {
  const [biz] = await tx.insert(s.businesses).values({
    name: "صالون لمسة", type: "صالون تجميل", timezone: "Asia/Riyadh", currency: "SAR", phone: "+966555000111",
  }).returning();
  const B = biz.id;
  const [owner, sara] = await tx.insert(s.users).values([
    { businessId: B, name: "منى العتيبي", email: "demo@wakeelak.test", passwordHash: pw, role: "owner" },
    { businessId: B, name: "سارة", email: "sara@wakeelak.test", passwordHash: pw, role: "staff" },
  ]).returning();

  const svc = await tx.insert(s.services).values([
    { businessId: B, name: "قص شعر", priceMinor: 6000, durationMin: 30 },
    { businessId: B, name: "قص وسشوار", priceMinor: 9000, durationMin: 60 },
    { businessId: B, name: "صبغة بدون أمونيا", priceMinor: 25000, durationMin: 120 },
    { businessId: B, name: "بروتين", priceMinor: 40000, durationMin: 150 },
  ]).returning();

  // معلومات يجيب منها الوكيل (قاعدة المعرفة)
  const knowledge = [
    { title: "وين موقعكم؟", text: "نحن في حي النرجس، شارع الأمير سعود، بجانب صيدلية النهدي، ويوجد مواقف أمام المحل." },
    { title: "طرق الدفع", text: "نقبل الدفع نقداً وبالبطاقة ومدى وApple Pay." },
    { title: "سياسة الإلغاء", text: "يمكن إلغاء الموعد أو تغييره مجاناً قبل 6 ساعات من وقته." },
  ];
  await tx.insert(s.knowledgeChunks).values(knowledge.map((k) => ({ businessId: B, ...k, searchText: normalizeArabic(`${k.title} ${k.text}`) })));

  await tx.insert(s.businessHours).values(
    [0, 1, 2, 3, 4, 6].map((d) => ({ businessId: B, weekday: d, opens: "10:00", closes: "22:00" }))
      .concat([{ businessId: B, weekday: 5, opens: "16:00", closes: "23:00" }]),
  );

  const cust = await tx.insert(s.customers).values([
    { businessId: B, name: "نورة", phone: "+966555000201" },
    { businessId: B, name: "ريم", phone: "+966555000202" },
    { businessId: B, name: "هند", phone: "+966555000203" },
    { businessId: B, name: "خالد للمقاولات", phone: "+966555000204" },
    { businessId: B, name: "مقهى الركن", phone: "+966555000205" },
  ]).returning();

  // الأوقات بتوقيت الرياض (UTC+3 طوال السنة، بلا توقيت صيفي) مهما كان توقيت الخادم
  const RIYADH_OFFSET_H = 3;
  const nowRiyadh = new Date(Date.now() + RIYADH_OFFSET_H * 3_600_000);
  const at = (h: number, m = 0, addDays = 0) => new Date(Date.UTC(
    nowRiyadh.getUTCFullYear(), nowRiyadh.getUTCMonth(), nowRiyadh.getUTCDate() + addDays, h - RIYADH_OFFSET_H, m,
  ));
  const appt = (c: number, sv: number, h: number, m: number, status: "confirmed" | "pending") => ({
    businessId: B, customerId: cust[c].id, serviceId: svc[sv].id, staffId: sara.id, status,
    startsAt: at(h, m), endsAt: new Date(at(h, m).getTime() + svc[sv].durationMin * 60000),
  });
  await tx.insert(s.appointments).values([
    appt(0, 2, 10, 0, "confirmed"), appt(1, 1, 12, 30, "pending"), appt(2, 3, 16, 30, "confirmed"),
  ]);

  await tx.insert(s.invoices).values([
    { businessId: B, customerId: cust[3].id, number: "1042", amountMinor: 85000, dueDate: at(12, 0, 2), status: "payment_claimed" },
    { businessId: B, customerId: cust[4].id, number: "1039", amountMinor: 120000, dueDate: at(12, 0, -5), status: "open" },
    { businessId: B, customerId: cust[1].id, number: "1045", amountMinor: 32000, dueDate: at(12, 0, 6), status: "open" },
  ]);

  const [conv] = await tx.insert(s.conversations).values({ businessId: B, customerId: cust[3].id, status: "needs_human" }).returning();
  await tx.insert(s.messages).values([
    { businessId: B, conversationId: conv.id, role: "customer", body: "دفعتها أمس بالتحويل البنكي" },
  ]);
  await tx.insert(s.handoffs).values({ businessId: B, conversationId: conv.id, reason: "payment_claim", summary: "العميل يقول إنه دفع فاتورة 1042 بالتحويل" });
  void owner;
});

console.log("تمت إضافة البيانات التجريبية: demo@wakeelak.test / demo12345");
await pool.end();
