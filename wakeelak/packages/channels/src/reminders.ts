/**
 * إرسال التذكيرات المستحقة. يُستدعى كل دقيقة من العامل الخلفي.
 * كل تذكير يُعالج في معاملة تقفل سطره (FOR UPDATE SKIP LOCKED)، فلا يُرسل مرتين حتى مع عدة عمّال.
 */
import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { appointments, businesses, channels, conversations, customers, db, messages, reminders, services } from "@wakeelak/db";
import { ACTIVE_STATUSES, humanDate, localDate, localTime } from "@wakeelak/agent";
import { waChannel } from "./deliver";
import { WhatsAppError, type WhatsAppSender } from "./whatsapp";

export type ReminderRun = { sent: number; failed: number; cancelled: number };

type ReminderText = { params: string[]; text: string };

/**
 * نص القالب. يجب أن يطابق نص القالب المعتمد في Meta (المتغيرات {{1}}..{{4}}):
 * appointment_24h: «مرحباً {{1}}، تذكير بموعدك لـ{{2}} في {{4}} {{3}}. للإلغاء أو التغيير رد على هذه الرسالة.»
 * appointment_2h:  «مرحباً {{1}}، موعدك لـ{{2}} في {{4}} اليوم الساعة {{3}}. نراك قريباً!»
 */
export function reminderText(template: string, v: { name: string; service: string; business: string; date: string; time: string }): ReminderText {
  if (template === "appointment_2h") {
    return { params: [v.name, v.service, v.time, v.business], text: `مرحباً ${v.name}، موعدك لـ${v.service} في ${v.business} اليوم الساعة ${v.time}. نراك قريباً!` };
  }
  const when = `${humanDate(v.date)} الساعة ${v.time}`;
  return { params: [v.name, v.service, when, v.business], text: `مرحباً ${v.name}، تذكير بموعدك لـ${v.service} في ${v.business} ${when}. للإلغاء أو التغيير رد على هذه الرسالة.` };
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
      if (r.targetType !== "appointment") return finish("cancelled", "نوع تذكير غير مدعوم بعد");

      const [a] = await tx.select({ appt: appointments, customer: customers, service: services.name, business: businesses })
        .from(appointments)
        .innerJoin(customers, eq(customers.id, appointments.customerId))
        .innerJoin(businesses, eq(businesses.id, appointments.businessId))
        .leftJoin(services, eq(services.id, appointments.serviceId))
        .where(and(eq(appointments.id, r.targetId), eq(appointments.businessId, r.businessId))).limit(1);
      if (!a || !(ACTIVE_STATUSES as readonly string[]).includes(a.appt.status)) return finish("cancelled", "الموعد لم يعد قائماً");
      if (a.appt.startsAt <= now) return finish("cancelled", "فات وقت الموعد");
      if (!a.business.remindersEnabled) return finish("cancelled", "التذكيرات موقوفة في المحل");
      if (a.customer.optOut) return finish("cancelled", "العميل أوقف التذكيرات");
      if (!a.customer.phone) return finish("failed", "لا يوجد رقم واتساب للعميل");

      const [channel] = await tx.select().from(channels)
        .where(and(eq(channels.businessId, r.businessId), eq(channels.kind, "whatsapp"), eq(channels.active, true))).limit(1);
      if (!channel) return finish("failed", "واتساب غير مربوط");

      const tz = a.business.timezone;
      const content = reminderText(r.template, {
        name: a.customer.name ?? "عميلنا العزيز", service: a.service ?? "خدمتك", business: a.business.name,
        date: localDate(a.appt.startsAt, tz), time: localTime(a.appt.startsAt, tz),
      });
      const cfg = channel.config ?? {};
      let wamid: string;
      try {
        wamid = await sender.sendTemplate(waChannel(channel), a.customer.phone, cfg.templates?.[r.template] ?? r.template, cfg.templateLanguage ?? "ar", content.params);
      } catch (e) {
        if (e instanceof WhatsAppError) return finish("failed", e.message.slice(0, 300));
        throw e;
      }

      // نحفظ التذكير في محادثة العميل حتى يعرف الوكيل سياقه إن رد العميل
      let [conv] = await tx.select({ id: conversations.id }).from(conversations)
        .where(and(eq(conversations.customerId, a.customer.id), eq(conversations.channelId, channel.id), ne(conversations.status, "closed")))
        .orderBy(sql`${conversations.lastMessageAt} desc`).limit(1);
      if (!conv) [conv] = await tx.insert(conversations).values({ businessId: r.businessId, customerId: a.customer.id, channelId: channel.id }).returning({ id: conversations.id });
      await tx.insert(messages).values({ businessId: r.businessId, conversationId: conv.id, role: "agent", body: content.text, externalId: wamid, deliveryStatus: "sent" });
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conv.id));
      return finish("sent", null);
    });
    if (!outcome) break;
    run[outcome === "sent" ? "sent" : outcome === "failed" ? "failed" : "cancelled"]++;
  }
  return run;
}

/** حالة التذكيرات لعدة مواعيد (لعرضها في التقويم). */
export async function remindersFor(appointmentIds: string[]) {
  if (!appointmentIds.length) return [];
  return db.select().from(reminders).where(and(eq(reminders.targetType, "appointment"), inArray(reminders.targetId, appointmentIds)));
}
