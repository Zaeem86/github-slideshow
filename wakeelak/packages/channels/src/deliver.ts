/** إرسال رسالة صادرة (رد الوكيل أو الموظف) إلى قناة العميل. */
import { and, desc, eq } from "drizzle-orm";
import { channels, conversations, customers, db, messages, type Channel } from "@wakeelak/db";
import { decryptSecret } from "./crypto";
import { WhatsAppError, type WaChannel, type WhatsAppSender } from "./whatsapp";

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function waChannel(ch: Channel): WaChannel {
  if (!ch.tokenEncrypted) throw new WhatsAppError("لا يوجد رمز وصول لهذا الرقم");
  return { phoneNumberId: ch.externalId, token: decryptSecret(ch.tokenEncrypted) };
}

export type DeliveryResult = "noop" | "sent" | "failed" | "already";

export async function deliverMessage(messageId: string, sender: WhatsAppSender, now = new Date()): Promise<DeliveryResult> {
  const [row] = await db.select({ msg: messages, channel: channels, phone: customers.phone })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .leftJoin(channels, eq(channels.id, conversations.channelId))
    .where(eq(messages.id, messageId)).limit(1);
  if (!row) return "noop";
  const { msg, channel, phone } = row;
  if (msg.role !== "agent" && msg.role !== "staff") return "noop";
  if (!channel || channel.kind !== "whatsapp") return "noop"; // الودجت يجلب الرسائل بنفسه
  if (msg.externalId) return "already";

  const fail = async (error: string) => {
    await db.update(messages).set({ deliveryStatus: "failed", deliveryError: error }).where(eq(messages.id, msg.id));
    return "failed" as const;
  };
  if (!channel.active) return fail("رقم واتساب غير مفعّل");
  if (!phone) return fail("لا يوجد رقم للعميل");

  // واتساب يسمح بالرسائل الحرة فقط خلال 24 ساعة من آخر رسالة للعميل
  const [lastIn] = await db.select({ at: messages.createdAt }).from(messages)
    .where(and(eq(messages.conversationId, msg.conversationId), eq(messages.role, "customer")))
    .orderBy(desc(messages.createdAt)).limit(1);
  if (!lastIn || now.getTime() - lastIn.at.getTime() > WINDOW_MS) return fail("مرّت أكثر من 24 ساعة على آخر رسالة من العميل؛ واتساب لا يسمح إلا بالقوالب المعتمدة");

  try {
    const wamid = await sender.sendText(waChannel(channel), phone, msg.body);
    await db.update(messages).set({ externalId: wamid, deliveryStatus: "sent", deliveryError: null }).where(eq(messages.id, msg.id));
    return "sent";
  } catch (e) {
    if (e instanceof WhatsAppError && (e.status === undefined || e.status < 500)) return fail(e.message);
    throw e; // خطأ مؤقت: يعيد الطابور المحاولة
  }
}
