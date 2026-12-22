import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { channels, conversations, customers, db, handoffs, messages, users } from "@wakeelak/db";

export type InboxFilter = "attention" | "all" | "bot" | "human" | "closed";

const FILTERS: Record<InboxFilter, SQL | undefined> = {
  attention: eq(conversations.status, "needs_human"),
  bot: eq(conversations.status, "bot"),
  human: eq(conversations.status, "human"),
  closed: eq(conversations.status, "closed"),
  all: ne(conversations.status, "closed"),
};

export async function listConversations(businessId: string, filter: InboxFilter) {
  const last = sql<string | null>`(select body from messages m where m.conversation_id = ${conversations.id} order by m.created_at desc limit 1)`;
  const lastRole = sql<string | null>`(select role from messages m where m.conversation_id = ${conversations.id} order by m.created_at desc limit 1)`;
  return db.select({
    id: conversations.id, status: conversations.status, lastMessageAt: conversations.lastMessageAt,
    customer: customers.name, phone: customers.phone, last, lastRole, channel: channels.kind,
  })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .leftJoin(channels, eq(channels.id, conversations.channelId))
    .where(and(eq(conversations.businessId, businessId), FILTERS[filter]))
    .orderBy(desc(conversations.lastMessageAt)).limit(100);
}

export async function inboxCounts(businessId: string) {
  const rows = await db.select({ status: conversations.status, n: sql<number>`count(*)::int` })
    .from(conversations).where(eq(conversations.businessId, businessId)).groupBy(conversations.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<string, number>>;
}

export async function getConversation(businessId: string, id: string) {
  const [conv] = await db.select({
    id: conversations.id, status: conversations.status, customer: customers.name, phone: customers.phone,
    assignedName: users.name, createdAt: conversations.createdAt, channel: channels.kind, customerId: customers.id,
  })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .leftJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(users, eq(users.id, conversations.assignedTo))
    .where(and(eq(conversations.businessId, businessId), eq(conversations.id, id))).limit(1);
  if (!conv) return null;
  const msgs = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.createdAt));
  const open = await db.select().from(handoffs).where(and(eq(handoffs.conversationId, id), isNull(handoffs.resolvedAt))).orderBy(desc(handoffs.createdAt));
  return { ...conv, messages: msgs, openHandoffs: open };
}

async function resolveHandoffs(tx: Pick<typeof db, "update">, conversationId: string) {
  await tx.update(handoffs).set({ resolvedAt: new Date() }).where(and(eq(handoffs.conversationId, conversationId), isNull(handoffs.resolvedAt)));
}

const inBusiness = (businessId: string, id: string) => and(eq(conversations.businessId, businessId), eq(conversations.id, id));

/** الموظف يستلم المحادثة: يتوقف الوكيل عن الرد عليها. */
export async function takeOver(businessId: string, id: string, userId: string) {
  await db.transaction(async (tx) => {
    const r = await tx.update(conversations).set({ status: "human", assignedTo: userId }).where(inBusiness(businessId, id)).returning({ id: conversations.id });
    if (r.length) await resolveHandoffs(tx, id);
  });
}

/** يعيد المحادثة للوكيل. يعيد true إن كانت آخر رسالة من العميل (ليرد عليها الوكيل). */
export async function returnToBot(businessId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const r = await tx.update(conversations).set({ status: "bot", assignedTo: null }).where(inBusiness(businessId, id)).returning({ id: conversations.id });
    if (!r.length) return false;
    await resolveHandoffs(tx, id);
    const [last] = await tx.select({ role: messages.role }).from(messages).where(eq(messages.conversationId, id)).orderBy(desc(messages.createdAt)).limit(1);
    return last?.role === "customer";
  });
}

export async function closeConversation(businessId: string, id: string) {
  await db.transaction(async (tx) => {
    const r = await tx.update(conversations).set({ status: "closed" }).where(inBusiness(businessId, id)).returning({ id: conversations.id });
    if (r.length) await resolveHandoffs(tx, id);
  });
}

/** رد موظف: يُحفظ ويستلم الموظف المحادثة تلقائياً. يعيد معرف الرسالة، أو null إن كانت المحادثة مغلقة. */
export async function staffReply(businessId: string, id: string, userId: string, body: string) {
  return db.transaction(async (tx) => {
    const r = await tx.update(conversations).set({ status: "human", assignedTo: userId, lastMessageAt: new Date() })
      .where(and(inBusiness(businessId, id), ne(conversations.status, "closed"))).returning({ id: conversations.id });
    if (!r.length) return null;
    const [m] = await tx.insert(messages).values({ businessId, conversationId: id, role: "staff", body }).returning({ id: messages.id });
    await resolveHandoffs(tx, id);
    return m.id;
  });
}
