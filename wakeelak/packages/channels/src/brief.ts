/**
 * The owner's morning summary, sent by email: today's appointments, invoices due and overdue,
 * what is waiting for the team, and what happened yesterday.
 * The background worker calls processDailyBriefs every minute.
 */
import { and, asc, count, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { addDays, entitlements, localDate, localTime, tzOffsetMinutes, zonedTime } from "@wakeelak/agent";
import { appointments, businesses, calendarConnections, conversations, customers, db, invoices, messages, reminders, replyDrafts, services, users, type Business } from "@wakeelak/db";
import { dirOf, fmtWeekday, money, toLocale, translator, type Locale } from "@wakeelak/i18n";
import { mailConfigured, sendMail, type Mail } from "./mail";
import { clock } from "./reminders";

/** The summary goes out from the chosen hour; if the worker was down for longer than this, that day is skipped. */
export const BRIEF_WINDOW_HOURS = 4;
export const BRIEF_HOURS = [5, 6, 7, 8, 9, 10, 11, 12] as const;
const LIST_LIMIT = 8;
const RETRY_MS = 15 * 60_000;

type InvoiceLine = { number: string; customer: string | null; amountMinor: number; dueDate: Date };
type InvoiceGroup = { count: number; totalMinor: number; lines: InvoiceLine[] };

export type Brief = {
  date: string;
  appointments: { time: Date; customer: string | null; service: string | null; staff: string | null }[];
  dueToday: InvoiceGroup;
  overdue: InvoiceGroup;
  waiting: number;
  paymentClaims: number;
  drafts: number;
  brokenCalendars: number;
  unmarked: number;
  yesterday: { customers: number; booked: number; reminders: number };
};

async function invoiceGroup(businessId: string, from: Date | null, to: Date): Promise<InvoiceGroup> {
  const where = and(eq(invoices.businessId, businessId), eq(invoices.status, "open"), from ? gte(invoices.dueDate, from) : undefined, lt(invoices.dueDate, to));
  const [sum] = await db.select({ n: count(), total: sql<number>`coalesce(sum(${invoices.amountMinor}), 0)::float8` }).from(invoices).where(where);
  const lines = sum.n ? await db.select({ number: invoices.number, customer: customers.name, amountMinor: invoices.amountMinor, dueDate: invoices.dueDate })
    .from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId)).where(where).orderBy(asc(invoices.dueDate)).limit(LIST_LIMIT) : [];
  return { count: sum.n, totalMinor: sum.total, lines };
}

export async function buildBrief(b: Pick<Business, "id" | "timezone">, now = new Date()): Promise<Brief> {
  const tz = b.timezone;
  const date = localDate(now, tz);
  const start = zonedTime(date, "00:00", tz), end = zonedTime(addDays(date, 1), "00:00", tz);
  const yStart = zonedTime(addDays(date, -1), "00:00", tz), weekAgo = zonedTime(addDays(date, -7), "00:00", tz);
  const active = inArray(appointments.status, ["pending", "confirmed"]);

  const appts = await db.select({ time: appointments.startsAt, customer: customers.name, service: services.name, staff: users.name })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(users, eq(users.id, appointments.staffId))
    .where(and(eq(appointments.businessId, b.id), inArray(appointments.status, ["pending", "confirmed", "completed"]), gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
    .orderBy(asc(appointments.startsAt));
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const [dueToday, overdue, waiting, paymentClaims, drafts, brokenCalendars, unmarked, wrote, booked, sent] = await Promise.all([
    invoiceGroup(b.id, start, end),
    invoiceGroup(b.id, null, start),
    n(db.select({ n: count() }).from(conversations).where(and(eq(conversations.businessId, b.id), eq(conversations.status, "needs_human")))),
    n(db.select({ n: count() }).from(invoices).where(and(eq(invoices.businessId, b.id), eq(invoices.status, "payment_claimed")))),
    n(db.select({ n: count() }).from(replyDrafts).where(eq(replyDrafts.businessId, b.id))),
    n(db.select({ n: count() }).from(calendarConnections).where(and(eq(calendarConnections.businessId, b.id), eq(calendarConnections.status, "reconnect")))),
    n(db.select({ n: count() }).from(appointments).where(and(eq(appointments.businessId, b.id), active, gte(appointments.startsAt, weekAgo), lt(appointments.startsAt, start)))),
    n(db.select({ n: sql<number>`count(distinct ${messages.conversationId})::int` }).from(messages)
      .where(and(eq(messages.businessId, b.id), eq(messages.role, "customer"), gte(messages.createdAt, yStart), lt(messages.createdAt, start)))),
    n(db.select({ n: count() }).from(appointments)
      .where(and(eq(appointments.businessId, b.id), eq(appointments.source, "agent"), gte(appointments.createdAt, yStart), lt(appointments.createdAt, start)))),
    n(db.select({ n: count() }).from(reminders)
      .where(and(eq(reminders.businessId, b.id), eq(reminders.status, "sent"), ne(reminders.template, "invoice_escalate"), gte(reminders.sentAt, yStart), lt(reminders.sentAt, start)))),
  ]);
  return { date, appointments: appts, dueToday, overdue, waiting, paymentClaims, drafts, brokenCalendars, unmarked, yesterday: { customers: wrote, booked, reminders: sent } };
}

export function briefIsEmpty(x: Brief) {
  return !x.appointments.length && !x.dueToday.count && !x.overdue.count && !x.waiting && !x.paymentClaims && !x.drafts && !x.brokenCalendars && !x.unmarked
    && !x.yesterday.customers && !x.yesterday.booked && !x.yesterday.reminders;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Section = { title: string; lines: string[] };

export function briefEmail(x: Brief, o: { locale: Locale; to: string; name: string; business: Pick<Business, "name" | "currency" | "timezone" | "reviewRequestsEnabled">; link: string }): Mail {
  const { locale, business: b } = o;
  const t = translator(locale);
  const day = fmtWeekday(locale, x.date);
  const fmtMoney = (v: number) => money(locale, v, b.currency);
  const more = (total: number, shown: number) => (total > shown ? [t("brief.more", { count: total - shown })] : []);
  const sections: Section[] = [];

  const needs = [
    ...(x.drafts ? [t("brief.drafts", { count: x.drafts })] : []),
    ...(x.brokenCalendars ? [t("brief.calendars", { count: x.brokenCalendars })] : []),
    ...(x.waiting ? [t("brief.waiting", { count: x.waiting })] : []),
    ...(x.paymentClaims ? [t("brief.claims", { count: x.paymentClaims })] : []),
    ...(x.unmarked ? [t("brief.unmarked", { count: x.unmarked }) + (b.reviewRequestsEnabled ? ` ${t("brief.unmarkedReview")}` : "")] : []),
  ];
  if (needs.length) sections.push({ title: t("brief.needsYou"), lines: needs });

  const appts = x.appointments.slice(0, LIST_LIMIT * 3).map((a) =>
    [clock(locale, localTime(a.time, b.timezone)), a.customer ?? t("home.customer"), a.service, a.staff].filter(Boolean).join(" · "));
  sections.push({ title: t("brief.appts", { count: x.appointments.length }), lines: appts.length ? [...appts, ...more(x.appointments.length, appts.length)] : [t("brief.noAppts")] });

  for (const [key, g] of [["brief.dueToday", x.dueToday], ["brief.overdue", x.overdue]] as const) {
    if (!g.count) continue;
    const lines = g.lines.map((i) => t("brief.invoiceLine", { number: i.number, customer: i.customer ?? t("home.customer"), amount: fmtMoney(i.amountMinor), due: fmtWeekday(locale, localDate(i.dueDate, b.timezone)) }));
    sections.push({ title: t(key, { count: g.count, total: fmtMoney(g.totalMinor) }), lines: [...lines, ...more(g.count, lines.length)] });
  }

  const y = x.yesterday;
  const did = [
    ...(y.customers ? [t("brief.yConversations", { count: y.customers })] : []),
    ...(y.booked ? [t("brief.yBooked", { count: y.booked })] : []),
    ...(y.reminders ? [t("brief.yReminders", { count: y.reminders })] : []),
  ];
  if (did.length) sections.push({ title: t("brief.yesterday"), lines: did });
  if (!needs.length && !x.appointments.length && !x.dueToday.count && !x.overdue.count) sections.unshift({ title: t("brief.nothing"), lines: [] });

  const subject = t("brief.subject", { business: b.name, date: day });
  const hello = t("brief.greeting", { name: o.name });
  const intro = t("brief.intro", { business: b.name, date: day });
  const text = [hello, intro, ...sections.map((s) => [s.title, ...s.lines.map((l) => `- ${l}`)].join("\n")), `${t("brief.open")}: ${o.link}`, `—\n${t("brief.footer")}`].join("\n\n");
  const html = `<!doctype html><html lang="${locale}" dir="${dirOf(locale)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;max-width:560px;margin:auto;padding:16px">`
    + `<p>${esc(hello)}<br>${esc(intro)}</p>`
    + sections.map((s) => `<h3 style="font-size:16px;margin:24px 0 8px">${esc(s.title)}</h3>`
      + (s.lines.length ? `<ul style="margin:0;padding-inline-start:20px">${s.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "")).join("")
    + `<p style="margin:24px 0"><a href="${esc(o.link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(t("brief.open"))}</a></p>`
    + `<hr style="border:none;border-top:1px solid #ddd;margin:24px 0"><p style="font-size:12px;color:#777">${esc(t("brief.footer"))}</p></body></html>`;
  return { to: o.to, subject, text, html };
}

const dashboardUrl = () => `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/dashboard`;

/** Builds and sends one business's summary to one of its users. */
export async function sendBrief(b: Business, to: { email: string; name: string; locale: string | null }, brief: Brief, send: (m: Mail) => Promise<void> = sendMail) {
  await send(briefEmail(brief, { locale: toLocale(to.locale ?? b.locale), to: to.email, name: to.name, business: b, link: dashboardUrl() }));
}

/** After a failed send, wait before trying that business again (per worker process). */
const retryAfter = new Map<string, number>();

export type BriefRun = { sent: number; skipped: number; failed: number };

export async function processDailyBriefs(now = new Date(), send?: (m: Mail) => Promise<void>, only?: string[]): Promise<BriefRun> {
  const run: BriefRun = { sent: 0, skipped: 0, failed: 0 };
  if (!send && !mailConfigured()) return run;
  const list = await db.select().from(businesses)
    .where(and(eq(businesses.dailyBriefEnabled, true), only ? inArray(businesses.id, only) : undefined));
  for (const b of list) {
    let today: string, hour: number;
    try {
      today = localDate(now, b.timezone);
      hour = new Date(now.getTime() + tzOffsetMinutes(now, b.timezone) * 60_000).getUTCHours();
    } catch { continue; }
    if (b.lastBriefOn === today || hour < b.dailyBriefHour || hour >= b.dailyBriefHour + BRIEF_WINDOW_HOURS) continue;
    if ((retryAfter.get(b.id) ?? 0) > now.getTime() || !entitlements(b, now).active) continue;
    // claim the day first, so that two workers can't both send it
    const [claimed] = await db.update(businesses).set({ lastBriefOn: today })
      .where(and(eq(businesses.id, b.id), or(isNull(businesses.lastBriefOn), ne(businesses.lastBriefOn, today))))
      .returning({ id: businesses.id });
    if (!claimed) continue;
    try {
      const [owner] = await db.select({ email: users.email, name: users.name, locale: users.locale }).from(users)
        .where(and(eq(users.businessId, b.id), eq(users.role, "owner"))).limit(1);
      const brief = await buildBrief(b, now);
      if (!owner || briefIsEmpty(brief)) { run.skipped++; continue; }
      await sendBrief(b, owner, brief, send);
      retryAfter.delete(b.id);
      run.sent++;
    } catch (e) {
      console.error(`[brief] ${b.id}:`, (e as Error).message);
      await db.update(businesses).set({ lastBriefOn: b.lastBriefOn }).where(eq(businesses.id, b.id));
      retryAfter.set(b.id, now.getTime() + RETRY_MS);
      run.failed++;
    }
  }
  return run;
}
