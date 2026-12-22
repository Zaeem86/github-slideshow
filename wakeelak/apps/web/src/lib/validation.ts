import { z } from "zod";

export const TIMEZONES = ["Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Qatar", "Asia/Bahrain", "Asia/Muscat", "Africa/Cairo", "Asia/Amman", "Asia/Baghdad", "Africa/Casablanca", "Europe/Istanbul"] as const;
export const CURRENCIES = ["SAR", "AED", "KWD", "QAR", "BHD", "OMR", "EGP", "JOD", "IQD", "MAD", "USD"] as const;

const email = z.string().trim().toLowerCase().email("البريد الإلكتروني غير صحيح").max(200);
const password = z.string().min(8, "كلمة المرور 8 أحرف على الأقل").max(200);
const name = (label: string) => z.string().trim().min(2, `${label} قصير جداً`).max(80, `${label} طويل جداً`);

export const signupSchema = z.object({
  businessName: name("اسم المحل"),
  businessType: name("نوع النشاط"),
  ownerName: name("الاسم"),
  email,
  password,
  timezone: z.enum(TIMEZONES).default("Asia/Riyadh"),
});

export const loginSchema = z.object({ email, password: z.string().min(1, "أدخل كلمة المرور") });

export const settingsSchema = z.object({
  name: name("اسم المحل"),
  type: name("نوع النشاط"),
  phone: z.string().trim().max(30).regex(/^\+?[0-9 ]*$/, "رقم الهاتف أرقام فقط").optional().transform((v) => v || null),
  timezone: z.enum(TIMEZONES),
  currency: z.enum(CURRENCIES),
  tone: z.enum(["friendly", "formal"]),
  agentInstructions: z.string().trim().max(2000, "التعليمات أطول من 2000 حرف").optional().transform((v) => v || null),
});

export const memberSchema = z.object({
  name: name("الاسم"),
  email,
  password,
  role: z.enum(["admin", "staff"]),
});

export const serviceSchema = z.object({
  name: name("اسم الخدمة"),
  price: z.coerce.number({ message: "السعر رقم" }).min(0, "السعر لا يكون سالباً").max(1_000_000),
  durationMin: z.coerce.number({ message: "المدة رقم" }).int("المدة بالدقائق").min(5, "أقل مدة 5 دقائق").max(600, "أطول مدة 600 دقيقة"),
});

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * نموذج ساعات العمل: لكل يوم d{0..6}_open (مفعّل) وفترة أولى o1/c1 وفترة ثانية اختيارية o2/c2.
 * الإغلاق قبل الفتح أو عنده (مثل 18:00–00:00) يعني بعد منتصف الليل.
 */
export function parseHoursForm(form: FormData): { rows: { weekday: number; opens: string; closes: string }[] } | { error: string } {
  const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const rows: { weekday: number; opens: string; closes: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (!form.get(`d${d}_open`)) continue;
    for (const p of [1, 2]) {
      const o = String(form.get(`d${d}_o${p}`) ?? "").slice(0, 5), c = String(form.get(`d${d}_c${p}`) ?? "").slice(0, 5);
      if (!o && !c && p === 2) continue;
      if (!hhmm.test(o) || !hhmm.test(c)) return { error: `أدخل وقتي الفتح والإغلاق ليوم ${DAYS[d]}` };
      if (o === c) return { error: `وقت الفتح والإغلاق متساويان يوم ${DAYS[d]}` };
      rows.push({ weekday: d, opens: o, closes: c });
    }
    const day = rows.filter((r) => r.weekday === d);
    if (day.length === 2 && day[1].opens < day[0].closes && day[0].closes > day[0].opens) return { error: `الفترتان متداخلتان يوم ${DAYS[d]}` };
  }
  return { rows };
}

/** رقم دولي اختياري: «+966 50…» أو «00966…». الرقم المحلي (05…) يُرفض لأن واتساب يحتاج رمز الدولة. */
const phoneOpt = z.string().trim().max(30).regex(/^\+?[0-9 ]*$/, "رقم الهاتف أرقام فقط").optional()
  .refine((v) => !v || /^(\+|00)[1-9]/.test(v.replace(/ /g, "")), "اكتب الجوال بالصيغة الدولية مع رمز الدولة، مثل +9665…")
  .transform((v) => (v ? `+${v.replace(/[^0-9]/g, "").replace(/^00/, "")}` : null));

export const manualBookingSchema = z.object({
  customerName: name("اسم العميل"),
  phone: phoneOpt,
  serviceId: z.string().uuid("اختر الخدمة"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "اختر التاريخ"),
  time: z.string().regex(hhmm, "اختر الوقت"),
  staffId: z.string().optional().transform((v) => (v && v !== "any" ? v : null)),
  notes: z.string().trim().max(500).optional().transform((v) => v || null),
});

export const whatsappSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^[0-9]{5,30}$/, "معرف رقم الهاتف (Phone number ID) أرقام فقط"),
  token: z.string().trim().min(20, "رمز الوصول قصير جداً").max(1000),
  templateLanguage: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, "رمز اللغة مثل ar أو en_US").default("ar"),
});

export const invoiceSchema = z.object({
  customerName: name("اسم العميل"),
  phone: phoneOpt,
  amount: z.string().trim().min(1, "أدخل المبلغ").transform((v, ctx) => {
    const n = parseAmountInput(v);
    if (n === null) { ctx.addIssue({ code: "custom", message: "المبلغ غير صحيح" }); return z.NEVER; }
    return n;
  }),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "اختر تاريخ الاستحقاق"),
  number: z.string().trim().max(40, "رقم الفاتورة طويل جداً").regex(/^[^\s/\\]*$/, "رقم الفاتورة بلا مسافات").optional().transform((v) => v?.replace(/^#/, "") || null),
  description: z.string().trim().max(500).optional().transform((v) => v || null),
  payUrl: z.string().trim().max(500).optional().transform((v) => v || null)
    .refine((v) => !v || /^https:\/\/[^\s]+$/.test(v), "رابط الدفع يجب أن يبدأ بـ https://"),
});

/** «1,200.50» أو «١٢٠٠» ← بالمئات */
function parseAmountInput(raw: string): number | null {
  const s = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,٬\s]/g, "").replace("٫", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100);
  return v > 0 && v < 1e12 ? v : null;
}

export const invoiceSettingsSchema = z.object({
  paymentInstructions: z.string().trim().max(1000, "التعليمات أطول من 1000 حرف").optional().transform((v) => v || null),
});

/** يحوّل FormData إلى كائن ويتحقق منه؛ يعيد أول رسالة خطأ بالعربية. */
export function parseForm<T extends z.ZodType>(schema: T, form: FormData): { data: z.infer<T> } | { error: string } {
  const res = schema.safeParse(Object.fromEntries(form));
  if (res.success) return { data: res.data };
  return { error: res.error.issues[0]?.message ?? "البيانات غير صحيحة" };
}

export type FormState = { ok?: string; error?: string } | null;
