import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { businesses, channels, conversations, customers, db, messages, replyDrafts } from "@wakeelak/db";

/** Public website-widget data. Everything is scoped to the business + the random visitor id. */

export async function widgetBusiness(businessId: string) {
  const [b] = await db.select({ id: businesses.id, name: businesses.name, locale: businesses.locale, approvalMode: businesses.approvalMode, assistantName: businesses.assistantName }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return b ?? null;
}

async function findConversation(businessId: string, visitorId: string) {
  const [row] = await db.select({ id: conversations.id, status: conversations.status })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(and(eq(conversations.businessId, businessId), eq(customers.visitorId, visitorId), ne(conversations.status, "closed")))
    .orderBy(desc(conversations.lastMessageAt)).limit(1);
  return row ?? null;
}

/** Whether this visitor has a conversation under way. */
export const hasConversation = async (businessId: string, visitorId: string) => !!(await findConversation(businessId, visitorId));

/** يحفظ رسالة الزائر (وينشئ القناة والعميل والمحادثة عند أول رسالة). */
export async function addVisitorMessage(businessId: string, visitorId: string, text: string) {
  return db.transaction(async (tx) => {
    const [channel] = await tx.insert(channels).values({ businessId, kind: "web_widget", externalId: businessId })
      .onConflictDoUpdate({ target: [channels.kind, channels.externalId], set: { active: true } })
      .returning({ id: channels.id });
    const [customer] = await tx.insert(customers).values({ businessId, visitorId, name: null }) // name unknown until they give it
      .onConflictDoUpdate({ target: [customers.businessId, customers.visitorId], set: { visitorId } })
      .returning({ id: customers.id });

    let [conv] = await tx.select({ id: conversations.id, status: conversations.status }).from(conversations)
      .where(and(eq(conversations.customerId, customer.id), ne(conversations.status, "closed")))
      .orderBy(desc(conversations.lastMessageAt)).limit(1);
    if (!conv) {
      [conv] = await tx.insert(conversations).values({ businessId, customerId: customer.id, channelId: channel.id })
        .returning({ id: conversations.id, status: conversations.status });
    }
    const [msg] = await tx.insert(messages).values({ businessId, conversationId: conv.id, role: "customer", body: text })
      .returning({ id: messages.id, createdAt: messages.createdAt });
    await tx.update(conversations).set({ lastMessageAt: sql`now()` }).where(eq(conversations.id, conv.id));
    return { conversationId: conv.id, status: conv.status, message: msg };
  });
}

/** رسائل محادثة الزائر الحالية (بدون سجل الأدوات الداخلي). */
export async function visitorMessages(businessId: string, visitorId: string, after?: Date) {
  const conv = await findConversation(businessId, visitorId);
  if (!conv) return { status: null, review: false, messages: [] };
  const rows = await db.select({ id: messages.id, role: messages.role, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.conversationId, conv.id), ne(messages.role, "system"), after ? gt(messages.createdAt, after) : undefined))
    .orderBy(asc(messages.createdAt)).limit(200);
  // a reply is waiting for approval: say so, without showing any of it
  const [draft] = await db.select({ id: replyDrafts.id }).from(replyDrafts).where(eq(replyDrafts.conversationId, conv.id)).limit(1);
  return { status: conv.status, review: !!draft, messages: rows };
}
