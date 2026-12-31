import { noteBooking } from "./notifications";
import { msg } from "@wakeelak/i18n";
import type { Feature } from "./plans";
import type Anthropic from "@anthropic-ai/sdk";
import {
  BookingNotFoundError, bookAppointment, bookingSetup, cancelAppointment, findService, formatSlotTimes, availableSlots,
  nextAvailableDays, rememberCustomerName, rescheduleAppointment, SlotUnavailableError, upcomingForCustomer,
} from "./booking";
import { claimInvoicePayment, customerOpenInvoices, findCustomerInvoice, invoiceUrl, InvoiceNotFoundError } from "./invoices";
import { searchKnowledge } from "./knowledge";
import { formatMoney } from "./prompt";
import { businesses, db, type DraftAction } from "@wakeelak/db";
import { eq } from "drizzle-orm";
import { humanDate, isValidDate, isValidTime, localDate, localTime, zonedTime } from "./time";

/** What the tools need to know about the current conversation. customerId is empty in the try-it box. */
export type ToolContext = {
  businessId: string;
  customerId: string | null;
  conversationId: string | null;
  /** Try-it box: nothing is written to the database */
  dryRun?: boolean;
  /** Approval mode: calendar changes are checked but not made; they are returned as actions to run on approval */
  defer?: boolean;
  /** A member approved this action: they need no notification of it */
  byStaff?: boolean;
  now?: Date;
  /** The business's plan features. Without them every tool is available (tests). */
  features?: ReadonlySet<Feature>;
};

const TOOL_FEATURE: Record<string, Feature> = {
  check_availability: "booking", book_appointment: "booking", list_my_appointments: "booking",
  cancel_appointment: "booking", reschedule_appointment: "booking",
  list_my_invoices: "invoices", report_payment: "invoices",
};

/** The tools the business's plan allows. */
export function toolsFor(features?: ReadonlySet<Feature>) {
  if (!features) return TOOLS;
  return TOOLS.filter((t) => !TOOL_FEATURE[t.name] || features.has(TOOL_FEATURE[t.name]));
}

export const HANDOFF_REASONS = ["complaint", "refund", "payment_claim", "unknown", "customer_request"] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number] | "refusal";

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_knowledge",
    description: "Searches the business's information (location, policies, payment methods, offers, service details, FAQs). Use it before answering anything not in your instructions. Write a short keyword query, in the language the information is likely written in.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Search words, e.g.: address, cancellation policy, card payment" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description: "Hands the conversation over to a human member of staff and stops your automatic replies in it. Use it for complaints, refund requests, payment claims, requests to talk to a person, or when you can't find the answer.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string", enum: [...HANDOFF_REASONS] },
        summary: { type: "string", description: "One-sentence summary of what the customer needs, for the staff member. Write it in the business's language." },
      },
      required: ["reason", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "check_availability",
    description: "Returns the free times to book a service on a given day, in the business's time zone. Use it before suggesting any time to the customer; if the day is full it suggests the nearest free days.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string", description: "Service name as in the business's service list" },
        date: { type: "string", description: "Date as YYYY-MM-DD in the business's time zone" },
      },
      required: ["service", "date"],
      additionalProperties: false,
    },
  },
  {
    name: "book_appointment",
    description: "Books an appointment for the current customer. Only use it after the customer has chosen a time returned by check_availability and confirmed the service, date and time.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string", description: "Service name" },
        date: { type: "string", description: "YYYY-MM-DD" },
        time: { type: "string", description: "HH:MM, 24-hour clock, e.g. 16:30" },
        customer_name: { type: "string", description: "The customer's name as they gave it, or an empty string if they didn't" },
      },
      required: ["service", "date", "time", "customer_name"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_appointments",
    description: "Lists the current customer's upcoming appointments with each booking id. Use it before cancelling or changing, or when the customer asks about their appointment.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "cancel_appointment",
    description: "Cancels an appointment of the current customer. Use the booking id from list_my_appointments, after the customer has confirmed which appointment they mean.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { appointment_id: { type: "string", description: "Booking id" } },
      required: ["appointment_id"],
      additionalProperties: false,
    },
  },
  {
    name: "reschedule_appointment",
    description: "Moves an appointment of the current customer to a new free time (check it first with check_availability).",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        appointment_id: { type: "string", description: "Booking id" },
        date: { type: "string", description: "YYYY-MM-DD" },
        time: { type: "string", description: "HH:MM" },
      },
      required: ["appointment_id", "date", "time"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_invoices",
    description: "Lists the current customer's unpaid invoices: number, amount, due date and the invoice page link for paying. Use it when the customer asks what they owe or about their invoice, or says they have paid.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "report_payment",
    description: "Records that the customer says they paid a given invoice, so its reminders stop until the business checks. It does not confirm the payment; only the business does.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        invoice_number: { type: "string", description: "Invoice number from list_my_invoices" },
        note: { type: "string", description: "What the customer said about the payment (method, date, transfer reference) or an empty string" },
      },
      required: ["invoice_number", "note"],
      additionalProperties: false,
    },
  },
];

export type ToolOutcome = { content: string; isError?: boolean; handoff?: { reason: HandoffReason; summary: string }; action?: DraftAction };

/** Told to the model in approval mode. Its reply is only sent if the change succeeds, so it can confirm it. */
const deferred = (what: string) => `${what} Staff will review your reply first: the change is made at the moment they send it. Write the reply as the confirmation the customer should receive.`;

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs a tool the model asked for. Inputs are treated as untrusted data.
 * Results are in English (the model restates them in the customer's language); dates name the weekday in English.
 */
export async function executeTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  const { businessId } = ctx;
  const now = ctx.now ?? new Date();
  const needs = TOOL_FEATURE[name];
  if (needs && ctx.features && !ctx.features.has(needs)) {
    return { content: "This service isn't available for this business. Hand the customer over to staff.", isError: true };
  }

  if (name === "search_knowledge") {
    if (!isStr(args.query)) return { content: "query is required", isError: true };
    const hits = await searchKnowledge(businessId, args.query.slice(0, 300));
    if (!hits.length) return { content: "No results in the business's information for this question." };
    return { content: hits.map((h, i) => `[${i + 1}] ${h.title ? `${h.title}\n` : ""}${h.text}`).join("\n\n") };
  }

  if (name === "handoff_to_human") {
    const reason = (HANDOFF_REASONS as readonly string[]).includes(args.reason as string) ? (args.reason as HandoffReason) : "unknown";
    const summary = isStr(args.summary) ? args.summary.slice(0, 500) : "The customer needs a member of staff";
    return {
      content: "The conversation was handed over to staff. Tell the customer briefly that a member of staff will reply soon, and don't promise an outcome.",
      handoff: { reason, summary },
    };
  }

  if (name === "check_availability" || name === "book_appointment" || name === "reschedule_appointment") {
    const date = String(args.date ?? "");
    if (!isValidDate(date)) return { content: "The date must be YYYY-MM-DD", isError: true };
    const setup = await bookingSetup(businessId);
    if (!setup) return { content: "Business not found", isError: true };
    const tz = setup.business.timezone;
    if (date < localDate(now, tz)) return { content: `That date has passed. Today is ${localDate(now, tz)}.`, isError: true };

    if (name === "reschedule_appointment") return reschedule(ctx, args, date, tz, now);

    const { service, all } = await findService(businessId, String(args.service ?? ""));
    if (!service) {
      return {
        content: all.length ? `No service with that name. The business's services: ${all.map((s) => s.name).join(", ")}.` : "No bookable services. Hand the customer over to staff.",
        isError: true,
      };
    }

    if (name === "check_availability") {
      const slots = await availableSlots(businessId, service.durationMin, date, now);
      if (slots.length) return { content: `Free times for "${service.name}" (${service.durationMin} min) on ${humanDate(date)} (${date}): ${formatSlotTimes(slots, tz)}.` };
      const next = await nextAvailableDays(businessId, service.durationMin, date, now);
      if (!next.length) return { content: `No free times for "${service.name}" on ${humanDate(date)} or in the following two weeks.` };
      return { content: `No free times on ${humanDate(date)}. Nearest free days:\n${next.map((d) => `- ${humanDate(d.date)} (${d.date}): ${formatSlotTimes(d.slots, tz, "en", 6)}`).join("\n")}` };
    }

    // book_appointment
    const time = String(args.time ?? "");
    if (!isValidTime(time)) return { content: "The time must be HH:MM", isError: true };
    const startsAt = zonedTime(date, time, tz);
    const when = `${humanDate(date)} ${date} at ${time}`;
    if (ctx.dryRun || ctx.defer || !ctx.customerId) {
      const ok = (await availableSlots(businessId, service.durationMin, date, now)).some((s) => s.start.getTime() === startsAt.getTime());
      if (ok && ctx.defer) {
        return { content: deferred(`Prepared: "${service.name}" on ${when}.`), action: { name: "book_appointment", input: args, info: { service: service.name, date, time } } };
      }
      return ok
        ? { content: `(Try-it mode: nothing was actually booked) The time is free; "${service.name}" would have been booked on ${when}.` }
        : { content: `${when} is not free. Suggest a time from check_availability.`, isError: true };
    }
    try {
      if (isStr(args.customer_name)) await rememberCustomerName(businessId, ctx.customerId, args.customer_name);
      const appt = await bookAppointment({ businessId, customerId: ctx.customerId, serviceId: service.id, startsAt, source: "agent", conversationId: ctx.conversationId, enforceHours: true, now });
      if (!ctx.byStaff) await noteBooking(businessId, "booked", { service: appt.serviceName, date, time });
      return { content: `Booked. Booking id: ${appt.id}\nService: ${appt.serviceName}\nTime: ${when}${appt.staffName ? `\nWith: ${appt.staffName}` : ""}\nConfirm the details to the customer briefly, and tell them they will get a reminder before the appointment.` };
    } catch (e) {
      if (e instanceof SlotUnavailableError) {
        const alt = e.alternatives.length ? ` Nearest free times: ${formatSlotTimes(e.alternatives, tz)}.` : "";
        return { content: `${when} is no longer free.${alt}`, isError: true };
      }
      throw e;
    }
  }

  if (name === "list_my_appointments") {
    if (!ctx.customerId) return { content: "(Try-it mode) This test customer has no appointments." };
    const setup = await bookingSetup(businessId);
    const tz = setup?.business.timezone ?? "UTC";
    const list = await upcomingForCustomer(businessId, ctx.customerId, now);
    if (!list.length) return { content: "This customer has no upcoming appointments." };
    return { content: list.map((a) => `- Booking id: ${a.id} | ${a.service ?? "Service"} | ${humanDate(localDate(a.startsAt, tz))} ${localDate(a.startsAt, tz)} at ${localTime(a.startsAt, tz)}${a.staff ? ` | with ${a.staff}` : ""}`).join("\n") };
  }

  if (name === "cancel_appointment") {
    const id = String(args.appointment_id ?? "");
    if (!UUID.test(id)) return { content: "Invalid booking id. Use list_my_appointments.", isError: true };
    if (ctx.dryRun || !ctx.customerId) return { content: "(Try-it mode: nothing was cancelled)" };
    if (ctx.defer) {
      const appt = await upcoming(businessId, ctx.customerId, id, now);
      if (!appt) return { content: "This customer has no upcoming appointment with that id.", isError: true };
      return { content: deferred(`Prepared: cancelling the appointment on ${humanDate(appt.date)} ${appt.date} at ${appt.time}.`), action: { name: "cancel_appointment", input: args, info: { service: appt.service, date: appt.date, time: appt.time } } };
    }
    try {
      const was = await upcoming(businessId, ctx.customerId, id, now);
      await cancelAppointment({ businessId, id, customerId: ctx.customerId, note: msg("note.cancelledByCustomer") });
      if (was && !ctx.byStaff) await noteBooking(businessId, "cancelled", was);
      return { content: "The appointment was cancelled and its reminders stopped. Confirm the cancellation to the customer briefly." };
    } catch (e) {
      if (e instanceof BookingNotFoundError) return { content: "This customer has no upcoming appointment with that id.", isError: true };
      throw e;
    }
  }

  if (name === "list_my_invoices" || name === "report_payment") {
    if (!ctx.customerId) return { content: "(Try-it mode) This test customer has no invoices." };
    const [b] = await db.select({ currency: businesses.currency, timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (name === "list_my_invoices") {
      const list = await customerOpenInvoices(businessId, ctx.customerId);
      if (!list.length) return { content: "This customer has no unpaid invoices." };
      const today = localDate(now, b.timezone);
      return {
        content: list.map((i) => {
          const due = localDate(i.dueDate, b.timezone);
          const state = i.status === "payment_claimed" ? "customer reported paying, waiting for the business to confirm" : due < today ? "overdue" : due === today ? "due today" : "due";
          return `- Invoice number ${i.number} | ${formatMoney(i.amountMinor, b.currency)} | due ${humanDate(due)} ${due} | ${state}${i.description ? ` | ${i.description}` : ""} | payment link: ${invoiceUrl(i.publicToken)}`;
        }).join("\n"),
      };
    }
    const number = String(args.invoice_number ?? "").trim();
    if (!number) return { content: "invoice_number is required", isError: true };
    if (ctx.dryRun) return { content: "(Try-it mode: nothing was recorded)" };
    const inv = await findCustomerInvoice(businessId, ctx.customerId, number);
    if (!inv) return { content: `This customer has no invoice number ${number}. Use list_my_invoices.`, isError: true };
    if (inv.status === "paid") return { content: `Invoice ${number} is already recorded as paid. Tell the customer their account is in order.` };
    if (inv.status === "payment_claimed") return { content: `A payment for invoice ${number} was already recorded and the business is checking it. Reassure the customer.` };
    if (inv.status !== "open") return { content: `Invoice ${number} was cancelled and needs no payment.` };
    try {
      await claimInvoicePayment({ businessId, id: inv.id, customerId: ctx.customerId, note: isStr(args.note) ? args.note : null, now });
    } catch (e) {
      if (e instanceof InvoiceNotFoundError) return { content: "Couldn't record the payment; hand the customer over to staff.", isError: true };
      throw e;
    }
    return { content: `Recorded that the customer paid invoice ${number}, and its reminders were stopped. Tell the customer the business will check the payment and confirm, and don't say the payment is confirmed.` };
  }

  return { content: `Unknown tool: ${name}`, isError: true };
}

async function reschedule(ctx: ToolContext, args: Record<string, unknown>, date: string, tz: string, now: Date): Promise<ToolOutcome> {
  const id = String(args.appointment_id ?? "");
  const time = String(args.time ?? "");
  if (!UUID.test(id)) return { content: "Invalid booking id. Use list_my_appointments.", isError: true };
  if (!isValidTime(time)) return { content: "The time must be HH:MM", isError: true };
  if (ctx.dryRun || !ctx.customerId) return { content: "(Try-it mode: nothing was moved)" };
  const when = `${humanDate(date)} ${date} at ${time}`;
  if (ctx.defer) {
    const appt = await upcoming(ctx.businessId, ctx.customerId, id, now);
    if (!appt) return { content: "This customer has no upcoming appointment with that id.", isError: true };
    const at = zonedTime(date, time, tz).getTime();
    const free = (await availableSlots(ctx.businessId, appt.durationMin, date, now, { excludeId: id })).some((s) => s.start.getTime() === at);
    if (!free) return { content: `${when} is not free. Check with check_availability and suggest another time.`, isError: true };
    return { content: deferred(`Prepared: moving the appointment to ${when}.`), action: { name: "reschedule_appointment", input: args, info: { service: appt.service, date, time, fromDate: appt.date, fromTime: appt.time } } };
  }
  try {
    const was = await upcoming(ctx.businessId, ctx.customerId, id, now);
    await rescheduleAppointment({ businessId: ctx.businessId, id, customerId: ctx.customerId, startsAt: zonedTime(date, time, tz), enforceHours: true, now });
    if (!ctx.byStaff) await noteBooking(ctx.businessId, "moved", { service: was?.service, date, time });
    return { content: `The appointment was moved to ${when}. Confirm the new time to the customer.` };
  } catch (e) {
    if (e instanceof BookingNotFoundError) return { content: "This customer has no upcoming appointment with that id.", isError: true };
    if (e instanceof SlotUnavailableError) return { content: `${when} is not free. Check with check_availability and suggest another time.`, isError: true };
    throw e;
  }
}

/** One of the customer's upcoming appointments, with local date, time and length. */
async function upcoming(businessId: string, customerId: string, id: string, now: Date) {
  const setup = await bookingSetup(businessId);
  const tz = setup?.business.timezone ?? "UTC";
  const a = (await upcomingForCustomer(businessId, customerId, now)).find((x) => x.id === id);
  if (!a) return null;
  return { service: a.service ?? undefined, date: localDate(a.startsAt, tz), time: localTime(a.startsAt, tz), durationMin: Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60_000) };
}
