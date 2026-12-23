import type { Feature } from "./plans";
import type Anthropic from "@anthropic-ai/sdk";
import {
  BookingNotFoundError, bookAppointment, bookingSetup, cancelAppointment, findService, formatSlotTimes, availableSlots,
  nextAvailableDays, rememberCustomerName, rescheduleAppointment, SlotUnavailableError, upcomingForCustomer,
} from "./booking";
import { claimInvoicePayment, customerOpenInvoices, findCustomerInvoice, invoiceUrl, InvoiceNotFoundError } from "./invoices";
import { searchKnowledge } from "./knowledge";
import { formatMoney } from "./prompt";
import { businesses, db } from "@wakeelak/db";
import { eq } from "drizzle-orm";
import { humanDate, isValidDate, isValidTime, localDate, localTime, zonedTime } from "./time";

/** ما تحتاجه الأدوات عن المحادثة الحالية. customerId فارغ في صندوق التجربة. */
export type ToolContext = {
  businessId: string;
  customerId: string | null;
  conversationId: string | null;
  /** صندوق التجربة: لا يُكتب شيء في قاعدة البيانات */
  dryRun?: boolean;
  now?: Date;
  /** مزايا باقة المحل. بدونها تُتاح كل الأدوات (الاختبارات). */
  features?: ReadonlySet<Feature>;
};

const TOOL_FEATURE: Record<string, Feature> = {
  check_availability: "booking", book_appointment: "booking", list_my_appointments: "booking",
  cancel_appointment: "booking", reschedule_appointment: "booking",
  list_my_invoices: "invoices", report_payment: "invoices",
};

/** الأدوات التي تسمح بها باقة المحل. */
export function toolsFor(features?: ReadonlySet<Feature>) {
  if (!features) return TOOLS;
  return TOOLS.filter((t) => !TOOL_FEATURE[t.name] || features.has(TOOL_FEATURE[t.name]));
}

export const HANDOFF_REASONS = ["complaint", "refund", "payment_claim", "unknown", "customer_request"] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number] | "refusal";

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_knowledge",
    description: "يبحث في معلومات المحل (الموقع، السياسات، طرق الدفع، العروض، تفاصيل الخدمات، الأسئلة الشائعة). استخدمه قبل الإجابة عن أي شيء غير موجود في تعليماتك. اكتب استعلاماً قصيراً بكلمات مفتاحية.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "كلمات البحث، مثل: موقع المحل، سياسة الإلغاء، الدفع بالبطاقة" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description: "يحوّل المحادثة إلى موظف بشري في المحل ويوقف ردودك الآلية عليها. استخدمه للشكاوى وطلبات الاسترداد وادعاءات الدفع وطلب التحدث مع شخص، أو عندما لا تجد الجواب.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string", enum: [...HANDOFF_REASONS] },
        summary: { type: "string", description: "ملخص من جملة واحدة لما يحتاجه العميل، يقرؤه الموظف" },
      },
      required: ["reason", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "check_availability",
    description: "يعيد الأوقات المتاحة لحجز خدمة في يوم معين بتوقيت المحل. استخدمه قبل اقتراح أي وقت على العميل؛ وإن كان اليوم ممتلئاً يقترح أقرب الأيام المتاحة.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string", description: "اسم الخدمة كما في قائمة خدمات المحل" },
        date: { type: "string", description: "التاريخ بصيغة YYYY-MM-DD بتوقيت المحل" },
      },
      required: ["service", "date"],
      additionalProperties: false,
    },
  },
  {
    name: "book_appointment",
    description: "يحجز موعداً للعميل الحالي. لا تستخدمه إلا بعد أن يختار العميل وقتاً أعادته check_availability ويؤكد الخدمة والتاريخ والوقت.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string", description: "اسم الخدمة" },
        date: { type: "string", description: "YYYY-MM-DD" },
        time: { type: "string", description: "HH:MM بنظام 24 ساعة، مثل 16:30" },
        customer_name: { type: "string", description: "اسم العميل كما ذكره، أو نص فارغ إن لم يذكره" },
      },
      required: ["service", "date", "time", "customer_name"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_appointments",
    description: "يعرض المواعيد القادمة للعميل الحالي مع رقم كل حجز. استخدمه قبل الإلغاء أو التغيير، أو حين يسأل العميل عن موعده.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "cancel_appointment",
    description: "يلغي موعداً للعميل الحالي. استخدم رقم الحجز من list_my_appointments، وبعد أن يؤكد العميل أي موعد يقصد.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { appointment_id: { type: "string", description: "رقم الحجز" } },
      required: ["appointment_id"],
      additionalProperties: false,
    },
  },
  {
    name: "reschedule_appointment",
    description: "ينقل موعداً للعميل الحالي إلى وقت جديد متاح (تحقق منه أولاً بـ check_availability).",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        appointment_id: { type: "string", description: "رقم الحجز" },
        date: { type: "string", description: "YYYY-MM-DD" },
        time: { type: "string", description: "HH:MM" },
      },
      required: ["appointment_id", "date", "time"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_invoices",
    description: "يعرض فواتير العميل الحالي غير المدفوعة: الرقم والمبلغ وتاريخ الاستحقاق ورابط صفحة الفاتورة للدفع. استخدمه حين يسأل العميل عن مستحقاته أو فاتورته أو يقول إنه دفع.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "report_payment",
    description: "يسجّل أن العميل يقول إنه دفع فاتورة معينة، فتتوقف تذكيراتها حتى يتحقق المحل. لا يؤكد الدفع؛ المحل وحده يؤكده.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        invoice_number: { type: "string", description: "رقم الفاتورة من list_my_invoices" },
        note: { type: "string", description: "ما قاله العميل عن الدفع (الطريقة، التاريخ، رقم الحوالة) أو نص فارغ" },
      },
      required: ["invoice_number", "note"],
      additionalProperties: false,
    },
  },
];

export type ToolOutcome = { content: string; isError?: boolean; handoff?: { reason: HandoffReason; summary: string } };

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ينفّذ أداة طلبها النموذج. المدخلات تُعامل كبيانات غير موثوقة. */
export async function executeTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  const { businessId } = ctx;
  const now = ctx.now ?? new Date();
  const needs = TOOL_FEATURE[name];
  if (needs && ctx.features && !ctx.features.has(needs)) {
    return { content: "هذه الخدمة غير متاحة لهذا المحل. حوّل العميل لموظف.", isError: true };
  }

  if (name === "search_knowledge") {
    if (!isStr(args.query)) return { content: "query مطلوب", isError: true };
    const hits = await searchKnowledge(businessId, args.query.slice(0, 300));
    if (!hits.length) return { content: "لا توجد نتائج في معلومات المحل لهذا السؤال." };
    return { content: hits.map((h, i) => `[${i + 1}] ${h.title ? `${h.title}\n` : ""}${h.text}`).join("\n\n") };
  }

  if (name === "handoff_to_human") {
    const reason = (HANDOFF_REASONS as readonly string[]).includes(args.reason as string) ? (args.reason as HandoffReason) : "unknown";
    const summary = isStr(args.summary) ? args.summary.slice(0, 500) : "العميل يحتاج موظفاً";
    return {
      content: "تم تحويل المحادثة إلى موظف. أخبر العميل باختصار أن أحد الموظفين سيرد عليه قريباً، ولا تعِده بنتيجة.",
      handoff: { reason, summary },
    };
  }

  if (name === "check_availability" || name === "book_appointment" || name === "reschedule_appointment") {
    const date = String(args.date ?? "");
    if (!isValidDate(date)) return { content: "التاريخ يجب أن يكون بصيغة YYYY-MM-DD", isError: true };
    const setup = await bookingSetup(businessId);
    if (!setup) return { content: "المحل غير موجود", isError: true };
    const tz = setup.business.timezone;
    if (date < localDate(now, tz)) return { content: `هذا التاريخ مضى. اليوم ${localDate(now, tz)}.`, isError: true };

    if (name === "reschedule_appointment") return reschedule(ctx, args, date, tz, now);

    const { service, all } = await findService(businessId, String(args.service ?? ""));
    if (!service) {
      return {
        content: all.length ? `لا توجد خدمة بهذا الاسم. خدمات المحل: ${all.map((s) => s.name).join("، ")}.` : "لا توجد خدمات قابلة للحجز. حوّل العميل لموظف.",
        isError: true,
      };
    }

    if (name === "check_availability") {
      const slots = await availableSlots(businessId, service.durationMin, date, now);
      if (slots.length) return { content: `الأوقات المتاحة لـ«${service.name}» (${service.durationMin} دقيقة) يوم ${humanDate(date)} (${date}): ${formatSlotTimes(slots, tz)}.` };
      const next = await nextAvailableDays(businessId, service.durationMin, date, now);
      if (!next.length) return { content: `لا توجد أوقات متاحة لـ«${service.name}» يوم ${humanDate(date)} ولا في الأسبوعين التاليين.` };
      return { content: `لا أوقات متاحة يوم ${humanDate(date)}. أقرب الأيام المتاحة:\n${next.map((d) => `- ${humanDate(d.date)} (${d.date}): ${formatSlotTimes(d.slots, tz, 6)}`).join("\n")}` };
    }

    // book_appointment
    const time = String(args.time ?? "");
    if (!isValidTime(time)) return { content: "الوقت يجب أن يكون بصيغة HH:MM", isError: true };
    const startsAt = zonedTime(date, time, tz);
    const when = `${humanDate(date)} الساعة ${time}`;
    if (ctx.dryRun || !ctx.customerId) {
      const ok = (await availableSlots(businessId, service.durationMin, date, now)).some((s) => s.start.getTime() === startsAt.getTime());
      return ok
        ? { content: `(وضع التجربة: لم يُحجز فعلياً) الوقت متاح، وكان سيُحجز «${service.name}» ${when}.` }
        : { content: `الوقت ${when} غير متاح. اقترح وقتاً من check_availability.`, isError: true };
    }
    try {
      if (isStr(args.customer_name)) await rememberCustomerName(businessId, ctx.customerId, args.customer_name);
      const appt = await bookAppointment({ businessId, customerId: ctx.customerId, serviceId: service.id, startsAt, source: "agent", conversationId: ctx.conversationId, enforceHours: true, now });
      return { content: `تم الحجز. رقم الحجز: ${appt.id}\nالخدمة: ${appt.serviceName}\nالموعد: ${when}${appt.staffName ? `\nمع: ${appt.staffName}` : ""}\nأكّد للعميل التفاصيل باختصار، وأخبره أنه سيصله تذكير قبل الموعد.` };
    } catch (e) {
      if (e instanceof SlotUnavailableError) {
        const alt = e.alternatives.length ? ` أقرب الأوقات المتاحة: ${formatSlotTimes(e.alternatives, tz)}.` : "";
        return { content: `الوقت ${when} لم يعد متاحاً.${alt}`, isError: true };
      }
      throw e;
    }
  }

  if (name === "list_my_appointments") {
    if (!ctx.customerId) return { content: "(وضع التجربة) لا توجد مواعيد لهذا العميل التجريبي." };
    const setup = await bookingSetup(businessId);
    const tz = setup?.business.timezone ?? "UTC";
    const list = await upcomingForCustomer(businessId, ctx.customerId, now);
    if (!list.length) return { content: "لا توجد مواعيد قادمة لهذا العميل." };
    return { content: list.map((a) => `- رقم الحجز: ${a.id} | ${a.service ?? "خدمة"} | ${humanDate(localDate(a.startsAt, tz))} ${localDate(a.startsAt, tz)} الساعة ${localTime(a.startsAt, tz)}${a.staff ? ` | مع ${a.staff}` : ""}`).join("\n") };
  }

  if (name === "cancel_appointment") {
    const id = String(args.appointment_id ?? "");
    if (!UUID.test(id)) return { content: "رقم الحجز غير صحيح. استخدم list_my_appointments.", isError: true };
    if (ctx.dryRun || !ctx.customerId) return { content: "(وضع التجربة: لم يُلغَ شيء)" };
    try {
      await cancelAppointment({ businessId, id, customerId: ctx.customerId, note: "ألغاه العميل" });
      return { content: "تم إلغاء الموعد وإيقاف تذكيراته. أكّد للعميل الإلغاء باختصار." };
    } catch (e) {
      if (e instanceof BookingNotFoundError) return { content: "لا يوجد موعد قادم بهذا الرقم لهذا العميل.", isError: true };
      throw e;
    }
  }

  if (name === "list_my_invoices" || name === "report_payment") {
    if (!ctx.customerId) return { content: "(وضع التجربة) لا توجد فواتير لهذا العميل التجريبي." };
    const [b] = await db.select({ currency: businesses.currency, timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (name === "list_my_invoices") {
      const list = await customerOpenInvoices(businessId, ctx.customerId);
      if (!list.length) return { content: "لا توجد فواتير غير مدفوعة لهذا العميل." };
      const today = localDate(now, b.timezone);
      return {
        content: list.map((i) => {
          const due = localDate(i.dueDate, b.timezone);
          const state = i.status === "payment_claimed" ? "أبلغ العميل عن دفعها وننتظر تأكيد المحل" : due < today ? "متأخرة" : due === today ? "تستحق اليوم" : "مستحقة";
          return `- فاتورة رقم ${i.number} | ${formatMoney(i.amountMinor, b.currency)} | الاستحقاق ${humanDate(due)} | ${state}${i.description ? ` | ${i.description}` : ""} | رابط الدفع: ${invoiceUrl(i.publicToken)}`;
        }).join("\n"),
      };
    }
    const number = String(args.invoice_number ?? "").trim();
    if (!number) return { content: "رقم الفاتورة مطلوب", isError: true };
    if (ctx.dryRun) return { content: "(وضع التجربة: لم يُسجَّل شيء)" };
    const inv = await findCustomerInvoice(businessId, ctx.customerId, number);
    if (!inv) return { content: `لا توجد فاتورة رقم ${number} لهذا العميل. استخدم list_my_invoices.`, isError: true };
    if (inv.status === "paid") return { content: `الفاتورة ${number} مسجلة مدفوعة من قبل. أخبر العميل أن حسابه سليم.` };
    if (inv.status === "payment_claimed") return { content: `سبق تسجيل دفع الفاتورة ${number}، والمحل يتحقق منه. طمئن العميل.` };
    if (inv.status !== "open") return { content: `الفاتورة ${number} ملغاة ولا تحتاج دفعاً.` };
    try {
      await claimInvoicePayment({ businessId, id: inv.id, customerId: ctx.customerId, note: isStr(args.note) ? args.note : null, now });
    } catch (e) {
      if (e instanceof InvoiceNotFoundError) return { content: "تعذّر تسجيل الدفع؛ حوّل العميل لموظف.", isError: true };
      throw e;
    }
    return { content: `سُجّل أن العميل دفع الفاتورة ${number} وأُوقفت تذكيراتها. أخبر العميل أن المحل سيتحقق من الدفع ويؤكد له، ولا تقل إن الدفع مؤكد.` };
  }

  return { content: `أداة غير معروفة: ${name}`, isError: true };
}

async function reschedule(ctx: ToolContext, args: Record<string, unknown>, date: string, tz: string, now: Date): Promise<ToolOutcome> {
  const id = String(args.appointment_id ?? "");
  const time = String(args.time ?? "");
  if (!UUID.test(id)) return { content: "رقم الحجز غير صحيح. استخدم list_my_appointments.", isError: true };
  if (!isValidTime(time)) return { content: "الوقت يجب أن يكون بصيغة HH:MM", isError: true };
  if (ctx.dryRun || !ctx.customerId) return { content: "(وضع التجربة: لم يُنقل شيء)" };
  const when = `${humanDate(date)} الساعة ${time}`;
  try {
    await rescheduleAppointment({ businessId: ctx.businessId, id, customerId: ctx.customerId, startsAt: zonedTime(date, time, tz), enforceHours: true, now });
    return { content: `تم نقل الموعد إلى ${when}. أكّد للعميل الموعد الجديد.` };
  } catch (e) {
    if (e instanceof BookingNotFoundError) return { content: "لا يوجد موعد قادم بهذا الرقم لهذا العميل.", isError: true };
    if (e instanceof SlotUnavailableError) return { content: `الوقت ${when} غير متاح. تحقق بـ check_availability واقترح وقتاً آخر.`, isError: true };
    throw e;
  }
}
