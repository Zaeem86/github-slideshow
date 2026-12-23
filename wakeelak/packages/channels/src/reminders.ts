/**
 * إرسال التذكيرات المستحقة. يُستدعى كل دقيقة من العامل الخلفي.
 * كل تذكير يُعالج في معاملة تقفل سطره (FOR UPDATE SKIP LOCKED)، فلا يُرسل مرتين حتى مع عدة عمّال.
 */
import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { appointments, businesses, channels, conversations, customers, db, invoices, messages, reminders, services } from "@wakeelak/db";
import { ACTIVE_STATUSES, featureError, formatMoney, hasFeature, humanDate, invoiceUrl, localDate, localTime } from "@wakeelak/agent";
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

/**
 * قوالب الفواتير. المتغيرات مرقّمة بترتيب ظهورها، ويجب أن يطابق النص القالب المعتمد في Meta.
 * القوالب كاملة معروضة في صفحة الإعدادات.
 */
export function invoiceReminderText(template: string, v: { name: string; number: string; amount: string; due: string; business: string; link: string }): ReminderText | null {
  type Key = keyof typeof v;
  // أجزاء القالب: نص ثابت، أو { k } لمتغير. يُرقَّم كل متغير بترتيب ظهوره ({{1}}، {{2}}…)
  const build = (parts: (string | { k: Key })[]): ReminderText => {
    const params: string[] = [];
    const text = parts.map((p) => (typeof p === "string" ? p : (params.push(v[p.k]), v[p.k]))).join("");
    return { params, text };
  };
  const N = { k: "name" as Key }, NUM = { k: "number" as Key }, AMT = { k: "amount" as Key }, DUE = { k: "due" as Key }, BIZ = { k: "business" as Key }, LINK = { k: "link" as Key };
  switch (template) {
    case "invoice_before_7d": return build(["مرحباً ", N, "، إشعار ودّي من ", BIZ, ": فاتورتك رقم ", NUM, " بمبلغ ", AMT, " تستحق ", DUE, ". التفاصيل والدفع: ", LINK]);
    case "invoice_before_3d": return build(["مرحباً ", N, "، تذكير بفاتورة ", BIZ, " رقم ", NUM, " بمبلغ ", AMT, " المستحقة ", DUE, ". ادفع من هنا: ", LINK]);
    case "invoice_due": return build(["صباح الخير ", N, "، فاتورة ", BIZ, " رقم ", NUM, " بمبلغ ", AMT, " تستحق اليوم. للدفع: ", LINK]);
    case "invoice_overdue_3d": return build(["مرحباً ", N, "، فاتورة ", BIZ, " رقم ", NUM, " بمبلغ ", AMT, " لم تُسدد بعد (استحقت ", DUE, "). إن كان هناك ما يعيق الدفع فرد علينا ونساعدك، وإن كنت دفعت فأخبرنا. للدفع: ", LINK]);
    default: return null;
  }
}

/** نصوص قوالب الفواتير بصيغة Meta ({{1}}…) لعرضها في الإعدادات. */
export function invoiceTemplateBodies(): Record<string, string> {
  const names = ["invoice_before_7d", "invoice_before_3d", "invoice_due", "invoice_overdue_3d"];
  return Object.fromEntries(names.map((t) => {
    const marks: Record<string, string> = {};
    let i = 0;
    const probe = new Proxy({} as Record<string, string>, { get: (_, k: string) => (marks[k] ??= `\u0000${k}\u0000`) });
    const r = invoiceReminderText(t, probe as never)!;
    let body = r.text;
    for (const p of r.params) body = body.replace(p, `{{${++i}}}`);
    return [t, body];
  }));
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
        if (!x || x.inv.status !== "open") return finish("cancelled", "الفاتورة لم تعد مستحقة");
        if (r.template === "invoice_escalate") {
          // بعد 7 أيام من التأخر: لا رسالة للعميل، بل تنبيه لصاحب المحل
          await tx.update(invoices).set({ escalatedAt: now }).where(eq(invoices.id, x.inv.id));
          return finish("sent", "نُبّه صاحب المحل");
        }
        if (!x.business.invoiceRemindersEnabled) return finish("cancelled", "تذكيرات الفواتير موقوفة في المحل");
        if (!hasFeature(x.business, "invoices", now) || !hasFeature(x.business, "whatsapp", now)) return finish("cancelled", featureError(hasFeature(x.business, "invoices", now) ? "whatsapp" : "invoices", x.business));
        if (x.customer.optOut) return finish("cancelled", "العميل أوقف التذكيرات");
        if (!x.customer.phone) return finish("failed", "لا يوجد رقم واتساب للعميل");
        const tz = x.business.timezone;
        const content = invoiceReminderText(r.template, {
          name: x.customer.name ?? "عميلنا العزيز", number: x.inv.number, amount: formatMoney(x.inv.amountMinor, x.business.currency),
          due: humanDate(localDate(x.inv.dueDate, tz)), business: x.business.name, link: invoiceUrl(x.inv.publicToken),
        });
        if (!content) return finish("cancelled", "قالب غير معروف");
        const sent = await sendTemplateToCustomer(tx, sender, r.businessId, x.customer.id, x.customer.phone, r.template, content, now);
        return finish(sent.ok ? "sent" : "failed", sent.ok ? null : sent.error);
      }

      const [a] = await tx.select({ appt: appointments, customer: customers, service: services.name, business: businesses })
        .from(appointments)
        .innerJoin(customers, eq(customers.id, appointments.customerId))
        .innerJoin(businesses, eq(businesses.id, appointments.businessId))
        .leftJoin(services, eq(services.id, appointments.serviceId))
        .where(and(eq(appointments.id, r.targetId), eq(appointments.businessId, r.businessId))).limit(1);
      if (!a || !(ACTIVE_STATUSES as readonly string[]).includes(a.appt.status)) return finish("cancelled", "الموعد لم يعد قائماً");
      if (a.appt.startsAt <= now) return finish("cancelled", "فات وقت الموعد");
      if (!a.business.remindersEnabled) return finish("cancelled", "التذكيرات موقوفة في المحل");
      if (!hasFeature(a.business, "booking", now) || !hasFeature(a.business, "whatsapp", now)) return finish("cancelled", featureError(hasFeature(a.business, "booking", now) ? "whatsapp" : "booking", a.business));
      if (a.customer.optOut) return finish("cancelled", "العميل أوقف التذكيرات");
      if (!a.customer.phone) return finish("failed", "لا يوجد رقم واتساب للعميل");

      const tz = a.business.timezone;
      const content = reminderText(r.template, {
        name: a.customer.name ?? "عميلنا العزيز", service: a.service ?? "خدمتك", business: a.business.name,
        date: localDate(a.appt.startsAt, tz), time: localTime(a.appt.startsAt, tz),
      });
      const sent = await sendTemplateToCustomer(tx, sender, r.businessId, a.customer.id, a.customer.phone, r.template, content, now);
      return finish(sent.ok ? "sent" : "failed", sent.ok ? null : sent.error);
    });
    if (!outcome) break;
    run[outcome === "sent" ? "sent" : outcome === "failed" ? "failed" : "cancelled"]++;
  }
  return run;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** يرسل قالباً لعميل عبر واتساب المحل، ويحفظ نصه في محادثته حتى يعرف الوكيل السياق إن رد. */
async function sendTemplateToCustomer(tx: Tx, sender: WhatsAppSender, businessId: string, customerId: string, phone: string, template: string, content: ReminderText, now: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const [channel] = await tx.select().from(channels)
    .where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp"), eq(channels.active, true))).limit(1);
  if (!channel) return { ok: false, error: "واتساب غير مربوط" };
  const cfg = channel.config ?? {};
  let wamid: string;
  try {
    wamid = await sender.sendTemplate(waChannel(channel), phone, cfg.templates?.[template] ?? template, cfg.templateLanguage ?? "ar", content.params);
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

/** حالة التذكيرات لعدة مواعيد (لعرضها في التقويم). */
export async function remindersFor(targetIds: string[], targetType: "appointment" | "invoice" = "appointment") {
  if (!targetIds.length) return [];
  return db.select().from(reminders).where(and(eq(reminders.targetType, targetType), inArray(reminders.targetId, targetIds))).orderBy(reminders.sendAt);
}
