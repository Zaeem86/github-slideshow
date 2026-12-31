import { desc, eq, sql } from "drizzle-orm";
import { entitlements, usageMonth } from "@wakeelak/agent";
import { businesses, db, platformFeedback } from "@wakeelak/db";

// مرجع صريح للجدول الخارجي داخل الاستعلامات الفرعية (drizzle يكتب العمود بلا اسم جدول هنا)
const B_ID = sql.raw(`"businesses"."id"`);
const F = (c: string) => sql.raw(`"platform_feedback"."${c}"`);

/** كل المحلات مع ما يحتاجه فريق المنصة لمتابعة الإطلاق التجريبي. */
export async function platformBusinesses() {
  const month = usageMonth();
  const rows = await db.select({
    b: businesses,
    owner: sql<string | null>`(select email from users u where u.business_id = ${B_ID} and u.role = 'owner' order by u.created_at limit 1)`,
    convs: sql<number>`coalesce((select conversations from usage x where x.business_id = ${B_ID} and x.month = ${month}), 0)::int`,
    lastMessage: sql<Date | null>`(select max(created_at) from messages m where m.business_id = ${B_ID})`,
    whatsapp: sql<boolean>`exists(select 1 from channels c where c.business_id = ${B_ID} and c.kind = 'whatsapp' and c.active)`,
    services: sql<number>`(select count(*) from services s where s.business_id = ${B_ID})::int`,
    knowledge: sql<number>`(select count(*) from knowledge_chunks k where k.business_id = ${B_ID})::int`,
    supportAllowed: sql<boolean>`exists(select 1 from support_grants g where g.business_id = ${B_ID} and g.revoked_at is null and g.expires_at > now())`,
    openHandoffs: sql<number>`(select count(*) from handoffs h where h.business_id = ${B_ID} and h.resolved_at is null)::int`,
  }).from(businesses).where(eq(businesses.internal, false)).orderBy(desc(businesses.createdAt));
  return rows.map((r) => ({
    ...r,
    lastMessage: r.lastMessage ? new Date(r.lastMessage) : null,
    ent: entitlements(r.b),
  }));
}

export async function platformFeedbackList() {
  return db.select({
    f: platformFeedback,
    business: sql<string>`(select name from businesses b where b.id = ${F("business_id")})`,
    author: sql<string | null>`(select name from users u where u.id = ${F("user_id")})`,
  }).from(platformFeedback).orderBy(sql`${platformFeedback.resolvedAt} is not null`, desc(platformFeedback.createdAt)).limit(100);
}
