/** حفظ رسائل واتساب الواردة وتحديثات التسليم. */
import { and, eq, ne, sql } from "drizzle-orm";
import { channels, conversations, customers, db, messages } from "@wakeelak/db";
import { toE164, type InboundMessage, type StatusUpdate } from "./whatsapp";

export type SavedInbound = { conversationId: string; status: string; duplicate: boolean } | null;

/** يحفظ رسالة واردة. يعيد null إن لم يكن الرقم مربوطاً بمحل، وduplicate إن وصلت من قبل (Meta تعيد الإرسال). */
export async function saveWhatsAppInbound(m: InboundMessage): Promise<SavedInbound> {
  const [channel] = await db.select().from(channels)
    .where(and(eq(channels.kind, "whatsapp"), eq(channels.externalId, m.phoneNumberId), eq(channels.active, true))).limit(1);
  if (!channel) return null;
  const businessId = channel.businessId;
  const phone = toE164(m.from);

  return db.transaction(async (tx) => {
    const [customer] = await tx.insert(customers).values({ businessId, phone, name: m.name })
      .onConflictDoUpdate({ target: [customers.businessId, customers.phone], set: { name: sql`coalesce(${customers.name}, excluded.name)` } })
      .returning({ id: customers.id });

    let [conv] = await tx.select({ id: conversations.id, status: conversations.status }).from(conversations)
      .where(and(eq(conversations.businessId, businessId), eq(conversations.customerId, customer.id), eq(conversations.channelId, channel.id), ne(conversations.status, "closed")))
      .orderBy(sql`${conversations.lastMessageAt} desc`).limit(1);
    if (!conv) {
      [conv] = await tx.insert(conversations).values({ businessId, customerId: customer.id, channelId: channel.id })
        .returning({ id: conversations.id, status: conversations.status });
    }

    const inserted = await tx.insert(messages).values({ businessId, conversationId: conv.id, role: "customer", body: m.text, externalId: m.wamid })
      .onConflictDoNothing({ target: messages.externalId }).returning({ id: messages.id });
    if (!inserted.length) return { conversationId: conv.id, status: conv.status, duplicate: true };
    await tx.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
    return { conversationId: conv.id, status: conv.status, duplicate: false };
  });
}

const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

/** تحديثات التسليم لا تصل بالترتيب دائماً: لا نرجع من «قُرئت» إلى «وصلت». */
export async function applyStatus(s: StatusUpdate) {
  if (!RANK[s.status]) return;
  await db.update(messages).set({ deliveryStatus: s.status, deliveryError: s.error })
    .where(and(eq(messages.externalId, s.wamid), sql`coalesce(case ${messages.deliveryStatus} when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 4 end, 0) < ${RANK[s.status]}`));
}
