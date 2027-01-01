import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, messageFeedback, messages } from "@wakeelak/db";

export const RANGE_DAYS = 30;

/**
 * أرقام آخر 30 يوماً لصاحب المحل: ما أنجزه الوكيل وما احتاج تدخلاً.
 * الأيام بتوقيت المحل.
 */
export async function analytics(businessId: string, tz: string) {
  const since = new Date(Date.now() - RANGE_DAYS * 86_400_000);
  const q = <T>(text: ReturnType<typeof sql>) => db.execute(text).then((r) => r.rows as T[]);

  const [conv] = await q<{ total: number; agent_only: number; handed: number }>(sql`
    select count(*)::int as total,
      count(*) filter (where exists(select 1 from messages m where m.conversation_id = c.id and m.role = 'agent')
        and not exists(select 1 from handoffs h where h.conversation_id = c.id)
        and not exists(select 1 from messages m where m.conversation_id = c.id and m.role = 'staff'))::int as agent_only,
      count(*) filter (where exists(select 1 from handoffs h where h.conversation_id = c.id))::int as handed
    from conversations c where c.business_id = ${businessId} and c.created_at >= ${since}`);

  const daily = await q<{ day: string; conversations: number; messages: number }>(sql`
    with days as (
      select generate_series((now() at time zone ${tz})::date - ${RANGE_DAYS - 1}::int, (now() at time zone ${tz})::date, interval '1 day')::date as day
    )
    select to_char(d.day, 'YYYY-MM-DD') as day,
      (select count(*) from conversations c where c.business_id = ${businessId} and (c.created_at at time zone ${tz})::date = d.day)::int as conversations,
      (select count(*) from messages m where m.business_id = ${businessId} and m.role = 'customer' and (m.created_at at time zone ${tz})::date = d.day)::int as messages
    from days d order by d.day`);

  const reasons = await q<{ reason: string; n: number }>(sql`
    select reason::text, count(*)::int as n from handoffs where business_id = ${businessId} and created_at >= ${since}
    group by reason order by n desc`);

  const [appts] = await q<{ by_agent: number; by_staff: number; cancelled: number; no_show: number; completed: number }>(sql`
    select count(*) filter (where source = 'agent')::int as by_agent, count(*) filter (where source <> 'agent')::int as by_staff,
      count(*) filter (where status = 'cancelled')::int as cancelled, count(*) filter (where status = 'no_show')::int as no_show,
      count(*) filter (where status = 'completed')::int as completed
    from appointments where business_id = ${businessId} and created_at >= ${since}`);

  const [inv] = await q<{ collected: number; paid: number; after_reminder: number; overdue_now: number }>(sql`
    select coalesce(sum(amount_minor) filter (where status = 'paid' and paid_at >= ${since}), 0)::bigint::float8 as collected,
      count(*) filter (where status = 'paid' and paid_at >= ${since})::int as paid,
      count(*) filter (where status = 'paid' and paid_at >= ${since}
        and exists(select 1 from reminders r where r.target_type = 'invoice' and r.target_id = invoices.id and r.status = 'sent' and r.sent_at <= invoices.paid_at))::int as after_reminder,
      count(*) filter (where status = 'open' and due_date < now())::int as overdue_now
    from invoices where business_id = ${businessId}`);

  const [rem] = await q<{ sent: number; failed: number }>(sql`
    select count(*) filter (where status = 'sent')::int as sent, count(*) filter (where status = 'failed')::int as failed
    from reminders where business_id = ${businessId} and send_at >= ${since} and template not in ('invoice_escalate', 'review_request')`);

  const [rates] = await q<{ up: number; down: number }>(sql`
    select count(*) filter (where rating = 1)::int as up, count(*) filter (where rating = -1)::int as down
    from message_feedback where business_id = ${businessId} and created_at >= ${since}`);

  // آخر الردود التي قيّمها الفريق بأنها تحتاج تحسيناً، مع سؤال العميل الذي سبقها
  const badReplies = await db.select({
    id: messageFeedback.id, messageId: messages.id, conversationId: messages.conversationId, reply: messages.body,
    note: messageFeedback.note, at: messageFeedback.createdAt,
    question: sql<string | null>`(select q.body from messages q where q.conversation_id = ${messages.conversationId} and q.role = 'customer' and q.created_at < ${messages.createdAt} order by q.created_at desc limit 1)`,
  }).from(messageFeedback).innerJoin(messages, eq(messages.id, messageFeedback.messageId))
    .where(and(eq(messageFeedback.businessId, businessId), eq(messageFeedback.rating, -1), gte(messageFeedback.createdAt, since)))
    .orderBy(desc(messageFeedback.createdAt)).limit(10);

  return { conv, daily, reasons, appts, inv, rem, rates, badReplies };
}
