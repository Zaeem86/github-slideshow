import { sql } from "drizzle-orm";
import { db } from "@wakeelak/db";

/**
 * أرقام وقوائم الصفحة الرئيسية. «اليوم» يُحسب بتوقيت المحل لا بتوقيت الخادم.
 */
export async function getDashboard(businessId: string, tz: string) {
  const todayStart = sql`(date_trunc('day', now() at time zone ${tz}) at time zone ${tz})`;
  const todayEnd = sql`(${todayStart} + interval '1 day')`;

  const [counts] = (await db.execute(sql`
    select
      (select count(*) from appointments where business_id = ${businessId}
         and starts_at >= ${todayStart} and starts_at < ${todayEnd} and status <> 'cancelled')::int as "apptsToday",
      (select count(*) from invoices where business_id = ${businessId}
         and status in ('open','payment_claimed') and due_date >= now() and due_date < now() + interval '7 days')::int as "dueThisWeek",
      (select count(*) from invoices where business_id = ${businessId}
         and status = 'open' and due_date < now())::int as "overdue",
      (select count(*) from handoffs where business_id = ${businessId} and resolved_at is null)::int as "openHandoffs",
      (select count(*) from messages where business_id = ${businessId}
         and role = 'agent' and created_at >= ${todayStart})::int as "agentRepliesToday",
      (select count(*) from services where business_id = ${businessId})::int as "services",
      (select count(*) from business_hours where business_id = ${businessId})::int as "hours",
      (select count(*) from channels where business_id = ${businessId} and active and kind <> 'web_widget')::int as "channels",
      (select count(*) from channels where business_id = ${businessId} and kind = 'web_widget')::int as "widget",
      (select count(*) from knowledge_chunks where business_id = ${businessId})::int as "knowledge",
      (select count(*) from users where business_id = ${businessId})::int as "members"
  `)).rows as Array<Record<string, number>>;

  const appts = (await db.execute(sql`
    select a.id, a.starts_at as "startsAt", a.status, c.name as customer, s.name as service
    from appointments a
    join customers c on c.id = a.customer_id
    left join services s on s.id = a.service_id
    where a.business_id = ${businessId} and a.starts_at >= ${todayStart} and a.starts_at < ${todayEnd}
      and a.status <> 'cancelled'
    order by a.starts_at limit 8
  `)).rows as Array<{ id: string; startsAt: Date; status: string; customer: string | null; service: string | null }>;

  const invs = (await db.execute(sql`
    select i.id, i.number, i.amount_minor as "amountMinor", i.due_date as "dueDate", i.status, c.name as customer
    from invoices i join customers c on c.id = i.customer_id
    where i.business_id = ${businessId} and i.status in ('open','payment_claimed')
    order by i.due_date limit 8
  `)).rows as Array<{ id: string; number: string; amountMinor: number; dueDate: Date; status: string; customer: string | null }>;

  const handoffs = (await db.execute(sql`
    select h.id, h.reason, h.summary, h.conversation_id as "conversationId", h.created_at as "createdAt"
    from handoffs h where h.business_id = ${businessId} and h.resolved_at is null
    order by h.created_at desc limit 8
  `)).rows as Array<{ id: string; reason: string; summary: string; conversationId: string; createdAt: Date }>;

  return { counts, appts, invs, handoffs };
}
