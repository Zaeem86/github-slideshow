import { ASSISTANT_NAME_MAX, BACKDROPS, PALETTES } from "./backdrop";
import { z } from "zod";
import { LOCALES, msg, translateMsg, type MessageKey, type T } from "@wakeelak/i18n";

/*
 * Error messages here are message keys (see @wakeelak/i18n msg()); parseForm translates them
 * into the language of whoever submitted the form.
 */

export const TIMEZONES = [
  "Europe/Helsinki", "Europe/Stockholm", "Europe/Tallinn", "Europe/Oslo", "Europe/Copenhagen", "Europe/Berlin", "Europe/London",
  "Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Qatar", "Asia/Bahrain", "Asia/Muscat", "Africa/Cairo", "Asia/Amman", "Asia/Baghdad", "Africa/Casablanca", "Europe/Istanbul",
] as const;
export const CURRENCIES = ["EUR", "SEK", "NOK", "DKK", "GBP", "USD", "SAR", "AED", "KWD", "QAR", "BHD", "OMR", "EGP", "JOD", "IQD", "MAD"] as const;
export const DEFAULT_TIMEZONE = "Europe/Helsinki";

/** The usual currency for a new business in this time zone. */
export function currencyFor(timezone: string): (typeof CURRENCIES)[number] {
  const map: Record<string, (typeof CURRENCIES)[number]> = {
    "Europe/Stockholm": "SEK", "Europe/Oslo": "NOK", "Europe/Copenhagen": "DKK", "Europe/London": "GBP",
    "Asia/Riyadh": "SAR", "Asia/Dubai": "AED", "Asia/Kuwait": "KWD", "Asia/Qatar": "QAR", "Asia/Bahrain": "BHD", "Asia/Muscat": "OMR",
    "Africa/Cairo": "EGP", "Asia/Amman": "JOD", "Asia/Baghdad": "IQD", "Africa/Casablanca": "MAD", "Europe/Istanbul": "USD",
  };
  return map[timezone] ?? "EUR";
}

const localeField = z.enum(LOCALES);

const email = z.string().trim().toLowerCase().email(msg("v.email")).max(200);
const password = z.string().min(8, msg("v.passwordShort")).max(200);
const name = (field: MessageKey) => z.string().trim().min(2, msg("v.tooShort", { field: `@${field}` })).max(80, msg("v.tooLong", { field: `@${field}` }));

export const signupSchema = z.object({
  businessName: name("f.businessName"),
  businessType: name("f.businessType"),
  ownerName: name("f.name"),
  email,
  password,
  timezone: z.enum(TIMEZONES).default(DEFAULT_TIMEZONE),
  locale: localeField.default("fi"),
  acceptTerms: z.literal("yes", msg("legal.mustAccept")),
});

export const loginSchema = z.object({ email, password: z.string().min(1, msg("v.passwordRequired")) });

export const settingsSchema = z.object({
  name: name("f.businessName"),
  type: name("f.businessType"),
  phone: z.string().trim().max(30).regex(/^\+?[0-9 ]*$/, msg("v.phoneDigits")).optional().transform((v) => v || null),
  timezone: z.enum(TIMEZONES),
  currency: z.enum(CURRENCIES),
  locale: localeField,
  tone: z.enum(["friendly", "formal"]),
  agentInstructions: z.string().trim().max(2000, msg("v.instructionsLong", { max: 2000 })).optional().transform((v) => v || null),
});

export const briefSettingsSchema = z.object({ hour: z.coerce.number().int().min(5).max(12) });

export const reviewSettingsSchema = z.object({
  reviewUrl: z.string().trim().max(500, msg("v.reviewUrl")).optional()
    .transform((v) => v || null)
    .refine((v) => v === null || (URL.canParse(v) && new URL(v).protocol === "https:" && !/\s/.test(v)), msg("v.reviewUrl")),
});

export const inviteSchema = z.object({
  name: name("f.name"),
  email,
  role: z.enum(["admin", "staff"]),
  locale: localeField,
});

export const acceptInviteSchema = z.object({ token: z.string().min(1), password });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(1), password });

export const serviceSchema = z.object({
  name: name("f.serviceName"),
  price: z.coerce.number({ message: msg("v.priceNumber") }).min(0, msg("v.priceNegative")).max(1_000_000),
  durationMin: z.coerce.number({ message: msg("v.durationNumber") }).int(msg("v.durationMinutes")).min(5, msg("v.durationMin", { min: 5 })).max(600, msg("v.durationMax", { max: 600 })),
});

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * نموذج ساعات العمل: لكل يوم d{0..6}_open (مفعّل) وفترة أولى o1/c1 وفترة ثانية اختيارية o2/c2.
 * الإغلاق قبل الفتح أو عنده (مثل 18:00–00:00) يعني بعد منتصف الليل.
 */
export function parseHoursForm(form: FormData): { rows: { weekday: number; opens: string; closes: string }[] } | { error: string } {
  const rows: { weekday: number; opens: string; closes: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (!form.get(`d${d}_open`)) continue;
    for (const p of [1, 2]) {
      const o = String(form.get(`d${d}_o${p}`) ?? "").slice(0, 5), c = String(form.get(`d${d}_c${p}`) ?? "").slice(0, 5);
      if (!o && !c && p === 2) continue;
      if (!hhmm.test(o) || !hhmm.test(c)) return { error: msg("v.hoursMissing", { day: `@day.${d}` }) };
      if (o === c) return { error: msg("v.hoursEqual", { day: `@day.${d}` }) };
      rows.push({ weekday: d, opens: o, closes: c });
    }
    const day = rows.filter((r) => r.weekday === d);
    if (day.length === 2 && day[1].opens < day[0].closes && day[0].closes > day[0].opens) return { error: msg("v.hoursOverlap", { day: `@day.${d}` }) };
  }
  return { rows };
}

/** Optional international number: "+358 40…" or "00358…". Local numbers (040…) are rejected: WhatsApp needs the country code. */
const phoneOpt = z.string().trim().max(30).regex(/^\+?[0-9 ]*$/, msg("v.phoneDigits")).optional()
  .refine((v) => !v || /^(\+|00)[1-9]/.test(v.replace(/ /g, "")), msg("v.phoneIntl"))
  .transform((v) => (v ? `+${v.replace(/[^0-9]/g, "").replace(/^00/, "")}` : null));

export const manualBookingSchema = z.object({
  customerName: name("f.customerName"),
  phone: phoneOpt,
  serviceId: z.string().uuid(msg("v.pickService")),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, msg("v.pickDate")),
  time: z.string().regex(hhmm, msg("v.pickTime")),
  staffId: z.string().optional().transform((v) => (v && v !== "any" ? v : null)),
  notes: z.string().trim().max(500).optional().transform((v) => v || null),
});

export const whatsappSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^[0-9]{5,30}$/, msg("v.waPhoneId")),
  token: z.string().trim().min(20, msg("v.waToken")).max(1000),
  templateLanguage: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, msg("v.waLang")),
});

export const invoiceSchema = z.object({
  customerName: name("f.customerName"),
  phone: phoneOpt,
  amount: z.string().trim().min(1, msg("v.amountRequired")).transform((v, ctx) => {
    const n = parseAmountInput(v);
    if (n === null) { ctx.addIssue({ code: "custom", message: msg("v.amountInvalid") }); return z.NEVER; }
    return n;
  }),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, msg("v.pickDueDate")),
  number: z.string().trim().max(40, msg("v.invoiceNumberLong")).regex(/^[^\s/\\]*$/, msg("v.invoiceNumberSpaces")).optional().transform((v) => v?.replace(/^#/, "") || null),
  description: z.string().trim().max(500).optional().transform((v) => v || null),
  payUrl: z.string().trim().max(500).optional().transform((v) => v || null)
    .refine((v) => !v || /^https:\/\/[^\s]+$/.test(v), msg("v.payUrl")),
});

/** "1,200.50", "1200,50" (Finnish decimal comma), "1 200" or Arabic digits → minor units */
function parseAmountInput(raw: string): number | null {
  let s = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[\s\u00a0\u202f٬]/g, "").replace("٫", ".");
  // "120,50" / "1.200,50": a comma followed by 1–2 final digits is the decimal separator
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100);
  return v > 0 && v < 1e12 ? v : null;
}

export const invoiceSettingsSchema = z.object({
  paymentInstructions: z.string().trim().max(1000, msg("v.instructionsLong", { max: 1000 })).optional().transform((v) => v || null),
});

/**
 * Turns FormData into an object and validates it. Returns the first error, translated with `t`
 * (without `t`, the raw message key — handy in tests).
 */
export function parseForm<S extends z.ZodType>(schema: S, form: FormData, t?: T): { data: z.infer<S> } | { error: string } {
  const res = schema.safeParse(Object.fromEntries(form));
  if (res.success) return { data: res.data };
  const raw = res.error.issues[0]?.message ?? "common.invalid";
  // zod's own messages (e.g. an unknown enum value) are not keys: show the generic one
  const encoded = raw.split("?{")[0].includes(".") && !raw.includes(" ") ? raw : "common.invalid";
  return { error: t ? translateMsg(t, encoded) : encoded };
}

/** `link`: a link for the user to copy (for example an invitation, when email sending is off). */
export type FormState = { ok?: string; error?: string; link?: string } | null;

/** Letters, digits, spaces and a little punctuation: the name goes into the chat and the assistant's instructions. */
export const assistantSettingsSchema = z.object({
  name: z.string().transform((v) => v.replace(/\s+/g, " ").trim()).pipe(z.string().max(ASSISTANT_NAME_MAX, "asst.invalidName").regex(/^[\p{L}\p{M}\p{N} ._'’-]*$/u, "asst.invalidName")),
  backdrop: z.enum(BACKDROPS),
  palette: z.enum(PALETTES).default("blue"),
});

const mailHost = z.string().trim().max(200).optional().transform((v) => v || undefined);
export const emailConnectSchema = z.object({
  address: z.string().trim().toLowerCase().pipe(z.email("val.email")),
  password: z.string().trim().min(1, "eml.result.login").max(200),
  imapHost: mailHost,
  smtpHost: mailHost,
  smtpPort: z.enum(["", "465", "587"]).optional().transform((v) => (v ? Number(v) : undefined)),
});

export const composeSchema = z.object({
  kind: z.enum(["email", "message"]),
  language: z.enum(["fi", "sv", "en", "ar"]),
  instruction: z.string().trim().min(3, "vo.say").max(2000, "vo.tooLongText"),
});
export const newEmailSchema = z.object({
  to: z.string().trim().toLowerCase().pipe(z.email("val.email")),
  subject: z.string().trim().min(1, "vo.subjectRequired").max(200, "vo.tooLongText"),
  body: z.string().trim().min(1, "vo.say").max(5000, "vo.tooLongText"),
});

export const accountNameSchema = z.object({ name: name("f.name") });
export const accountEmailSchema = z.object({ email, current: z.string().min(1, msg("v.passwordRequired")).max(200) });
export const accountPasswordSchema = z.object({ current: z.string().min(1, msg("v.passwordRequired")).max(200), password });
