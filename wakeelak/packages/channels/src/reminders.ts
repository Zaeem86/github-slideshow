/**
 * Sends due reminders. Called every minute by the background worker.
 * Each reminder is handled in a transaction that locks its row (FOR UPDATE SKIP LOCKED), so it is never sent twice, even with several workers.
 * Texts are in the business's customer language; each language has its own WhatsApp template text (see templateBodies).
 */
import { and, eq, gt, inArray, lte, ne, sql } from "drizzle-orm";
import { appointments, businesses, channels, conversations, customers, db, invoices, messages, reminders, services } from "@wakeelak/db";
import { ACTIVE_STATUSES, featureError, hasFeature, invoiceUrl, localDate, localTime, REVIEW_REPEAT_DAYS, REVIEW_TEMPLATE } from "@wakeelak/agent";
import { fmtWeekday, money, msg, toLocale, translator, type Locale, type MessageKey } from "@wakeelak/i18n";
import { waChannel } from "./deliver";
import { WhatsAppError, type WhatsAppSender } from "./whatsapp";

export type ReminderRun = { sent: number; failed: number; cancelled: number };

type ReminderText = { params: string[]; text: string };

export const TEMPLATE_KEYS = {
  appointment_24h: "tpl.appointment_24h",
  appointment_2h: "tpl.appointment_2h",
  invoice_before_7d: "tpl.invoice_before_7d",
  invoice_before_3d: "tpl.invoice_before_3d",
  invoice_due: "tpl.invoice_due",
  invoice_overdue_3d: "tpl.invoice_overdue_3d",
  review_request: "tpl.review_request",
} as const satisfies Record<string, MessageKey>;
export type TemplateName = keyof typeof TEMPLATE_KEYS;

/** WhatsApp template language code for each customer language. */
export const WA_LANGUAGE: Record<Locale, string> = { fi: "fi", sv: "sv", en: "en", ar: "ar" };

/**
 * Fills a template in the given language. WhatsApp numbers the variables {{1}}, {{2}}… in the order they appear in
 * the approved text, and that order differs between languages, so params follow the order of {vars} in that language's text.
 */
export function templateText(locale: Locale, template: string, vars: Record<string, string>): ReminderText | null {
  const key = TEMPLATE_KEYS[template as TemplateName];
  if (!key) return null;
  const raw = translator(locale)(key, Object.fromEntries(Object.keys(vars).map((k) => [k, `{${k}}`])));
  const params: string[] = [];
  const text = raw.replace(/\{(\w+)\}/g, (_, k: string) => { const v = vars[k] ?? ""; params.push(v); return v; });
  return { params, text };
}

/** Template texts in Meta format ({{1}}…), to show in Settings so the owner can submit them for approval. */
export function templateBodies(locale: Locale): Record<TemplateName, string> {
  return Object.fromEntries(Object.entries(TEMPLATE_KEYS).map(([name, key]) => {
    let i = 0;
    const raw = translator(locale)(key, new Proxy({}, { get: (_, k) => `{${String(k)}}` }) as never);
    return [name, raw.replace(/\{(\w+)\}/g, () => `{{${++i}}}`)];
  })) as Record<TemplateName, string>;
}

/** "19:00" → "19.00" in Finnish and Finland-Swedish, as written in Finland. */
export const clock = (locale: Locale, hhmm: string) => (locale === "fi" || locale === "sv" ? hhmm.replace(":", ".") : hhmm);

/** Appointment reminder text. date is YYYY-MM-DD, time HH:MM, both in the business's time zone. */
export function reminderText(template: string, v: { name: string; service: string; business: string; date: string; time: string }, locale: Locale = "fi"): ReminderText {
  return templateText(locale, template === "appointment_2h" ? template : "appointment_24h", { name: v.name, service: v.service, business: v.business, day: fmtWeekday(locale, v.date), time: clock(locale, v.time) })!;
}

/** Invoice reminder text, or null for an unknown template. */
export function invoiceReminderText(template: string, v: { name: string; number: string; amount: string; due: string; business: string; link: string }, locale: Locale = "fi"): ReminderText | null {
  if (!template.startsWith("invoice_")) return null;
  return templateText(locale, template, v);
}

export async function processDueReminders(sender: WhatsAppSender, now = new Date(), limit = 200): Promise<ReminderRun> {
  const run: ReminderRun = { sent: 0, failed: 0, cancelled: 0 };
  for (let i = 0; i < limit; i++) {
    const outcome = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(reminders)
        .where(and(eq(reminders.status, "pending"), lte(reminders.sendAt, now)))
        .orderBy(reminders.sendAt).limit(1).for("update", { skipLocked: true });
      if (!r) return null;
      const finish = async (status: "sent" | "failed" | "cancelled", note: string | null) => {
        await tx.update(reminders).set({ status, note, sentAt: status === "sent" ? now : null }).where(eq(reminders.id, r.id));
        return status;
      };
      if (r.targetType === "invoice") {
        const [x] = await tx.select({ inv: invoices, customer: customers, business: businesses })
          .from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId)).innerJoin(businesses, eq(businesses.id, invoices.businessId))
          .where(and(eq(invoices.id, r.targetId), eq(invoices.businessId, r.businessId))).limit(1);
        if (!x || x.inv.status !== "open") return finish("cancelled", msg("note.invoiceNotDue"));
        if (r.template === "invoice_escalate") {
          // 7 days overdue: no message to the customer, an alert for the owner instead
          await tx.update(invoices).set({ escalatedAt: now }).where(eq(invoices.id, x.inv.id));
          return finish("sent", msg("note.ownerAlerted"));
        }
        if (!x.business.invoiceRemindersEnabled) return finish("cancelled", msg("note.invoiceRemindersOff"));
        if (!hasFeature(x.business, "invoices", now) || !hasFeature(x.business, "whatsapp", now)) return finish("cancelled", featureError(hasFeature(x.business, "invoices", now) ? "whatsapp" : "invoices", x.business));
        if (x.customer.optOut) return finish("cancelled", msg("note.customerOptedOut"));
        if (!x.customer.phone) return finish("failed", msg("note.noPhone"));
        const tz = x.business.timezone;
        const loc = toLocale(x.business.locale);
        const content = invoiceReminderText(r.template, {
          name: x.customer.name ?? translator(loc)("tpl.dearCustomer"), number: x.inv.number, amount: money(loc, x.inv.amountMinor, x.business.currency),
          due: fmtWeekday(loc, localDate(x.inv.dueDate, tz)), business: x.business.name, link: invoiceUrl(x.inv.publicToken),
        }, loc);
        if (!content) return finish("cancelled", msg("note.unknownTemplate"));
        const sent = await sendTemplateToCustomer(tx, sender, r.businessId, x.customer.id, x.customer.phone, r.template, content, now, loc);
        return finish(sent.ok ? "sent" : "failed", sent.ok ? null : sent.error);
      }

      const [a] = await tx.select({ appt: appointments, customer: customers, service: services.name, business: businesses })
        .from(appointments)
        .innerJoin(customers, eq(customers.id, appointments.customerId))
        .innerJoin(businesses, eq(businesses.id, appointments.businessId))
        .leftJoin(services, eq(services.id, appointments.serviceId))
        .where(and(eq(appointments.id, r.targetId), eq(appointments.businessId, r.businessId))).limit(1);
      if (r.template === REVIEW_TEMPLATE) {
        if (!a || a.appt.status !== "completed") return finish("cancelled", msg("note.reviewNotDone"));
        if (!a.business.reviewRequestsEnabled || !a.business.reviewUrl) return finish("cancelled", msg("note.reviewOff"));
        if (!hasFeature(a.business, "booking", now) || !hasFeature(a.business, "whatsapp", now)) return finish("cancelled", featureError(hasFeature(a.business, "booking", now) ? "whatsapp" : "booking", a.business));
        if (a.customer.optOut) return finish("cancelled", msg("note.customerOptedOut"));
        if (!a.customer.phone) return finish("failed", msg("note.noPhone"));
        // don't ask a regular customer after every visit
        const [asked] = await tx.select({ id: reminders.id }).from(reminders)
          .innerJoin(appointments, eq(appointments.id, reminders.targetId))
          .where(and(eq(reminders.businessId, r.businessId), eq(reminders.template, REVIEW_TEMPLATE), eq(reminders.status, "sent"),
            eq(appointments.customerId, a.customer.id), gt(reminders.sentAt, new Date(now.getTime() - REVIEW_REPEAT_DAYS * 86_400_000)))).limit(1);
        if (asked) return finish("cancelled", msg("note.reviewRecent"));
        const loc = toLocale(a.business.locale);
        const content = templateText(loc, REVIEW_TEMPLATE, {
          name: a.customer.name ?? translator(loc)("tpl.dearCustomer"), business: a.business.name, link: a.business.reviewUrl,
        })!;
        const sent = await sendTemplateToCustomer(tx, sender, r.businessId, a.customer.id, a.customer.phone, r.template, content, now, loc);
        return finish(sent.ok ? "sent" : "failed", sent.ok ? null : sent.error);
      }
      if (!a || !(ACTIVE_STATUSES as readonly string[]).includes(a.appt.status)) return finish("cancelled", msg("note.apptGone"));
      if (a.appt.startsAt <= now) return finish("cancelled", msg("note.apptPassed"));
      if (!a.business.remindersEnabled) return finish("cancelled", msg("note.remindersOff"));
      if (!hasFeature(a.business, "booking", now) || !hasFeature(a.business, "whatsapp", now)) return finish("cancelled", featureError(hasFeature(a.business, "booking", now) ? "whatsapp" : "booking", a.business));
      if (a.customer.optOut) return finish("cancelled", msg("note.customerOptedOut"));
      if (!a.customer.phone) return finish("failed", msg("note.noPhone"));

      const tz = a.business.timezone;
      const loc = toLocale(a.business.locale);
      const t = translator(loc);
      const content = reminderText(r.template, {
        name: a.customer.name ?? t("tpl.dearCustomer"), service: a.service ?? t("tpl.yourService"), business: a.business.name,
        date: localDate(a.appt.startsAt, tz), time: localTime(a.appt.startsAt, tz),
      }, loc);
      const sent = await sendTemplateToCustomer(tx, sender, r.businessId, a.customer.id, a.customer.phone, r.template, content, now, loc);
      return finish(sent.ok ? "sent" : "failed", sent.ok ? null : sent.error);
    });
    if (!outcome) break;
    run[outcome === "sent" ? "sent" : outcome === "failed" ? "failed" : "cancelled"]++;
  }
  return run;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Sends a template to a customer through the business's WhatsApp and saves its text in their conversation, so the agent has the context if they reply. */
async function sendTemplateToCustomer(tx: Tx, sender: WhatsAppSender, businessId: string, customerId: string, phone: string, template: string, content: ReminderText, now: Date, locale: Locale): Promise<{ ok: true } | { ok: false; error: string }> {
  const [channel] = await tx.select().from(channels)
    .where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp"), eq(channels.active, true))).limit(1);
  if (!channel) return { ok: false, error: msg("note.waNotConnected") };
  const cfg = channel.config ?? {};
  let wamid: string;
  try {
    wamid = await sender.sendTemplate(waChannel(channel), phone, cfg.templates?.[template] ?? template, cfg.templateLanguage ?? WA_LANGUAGE[locale], content.params);
  } catch (e) {
    if (e instanceof WhatsAppError) return { ok: false, error: e.message.slice(0, 300) };
    throw e;
  }
  let [conv] = await tx.select({ id: conversations.id }).from(conversations)
    .where(and(eq(conversations.customerId, customerId), eq(conversations.channelId, channel.id), ne(conversations.status, "closed")))
    .orderBy(sql`${conversations.lastMessageAt} desc`).limit(1);
  if (!conv) [conv] = await tx.insert(conversations).values({ businessId, customerId, channelId: channel.id }).returning({ id: conversations.id });
  await tx.insert(messages).values({ businessId, conversationId: conv.id, role: "agent", body: content.text, externalId: wamid, deliveryStatus: "sent" });
  await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conv.id));
  return { ok: true };
}

/** Reminder status for several appointments (shown in the calendar). */
export async function remindersFor(targetIds: string[], targetType: "appointment" | "invoice" = "appointment") {
  if (!targetIds.length) return [];
  return db.select().from(reminders).where(and(eq(reminders.targetType, targetType), inArray(reminders.targetId, targetIds))).orderBy(reminders.sendAt);
}
