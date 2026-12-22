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

/** يحوّل FormData إلى كائن ويتحقق منه؛ يعيد أول رسالة خطأ بالعربية. */
export function parseForm<T extends z.ZodType>(schema: T, form: FormData): { data: z.infer<T> } | { error: string } {
  const res = schema.safeParse(Object.fromEntries(form));
  if (res.success) return { data: res.data };
  return { error: res.error.issues[0]?.message ?? "البيانات غير صحيحة" };
}

export type FormState = { ok?: string; error?: string } | null;
