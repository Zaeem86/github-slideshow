import { and, eq, inArray } from "drizzle-orm";
import { cancelSubscriptionNow, disconnectEmail, revokeCalendars } from "@wakeelak/channels";
import {
  appointments, businesses, businessHours, calendarConnections, channels, conversations, customers, db, emailAccounts, emails, handoffs, invoices,
  knowledgeChunks, messages, platformFeedback, platformStaff, reminders, replyDrafts, services, supportGrants, supportVisits, usage, users,
} from "@wakeelak/db";

/** كل بيانات المحل بصيغة JSON (حق المحل في نقل بياناته). لا أسرار: لا كلمات مرور ولا رموز. */
export async function exportBusiness(businessId: string) {
  const by = <T extends { businessId: unknown }>(t: T) => eq(t.businessId as never, businessId);
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  const { calendarToken: _c, stripeCustomerId: _s, stripeSubscriptionId: _ss, ...business } = b;
  const [team, chans, cust, convs, svc, hours, appts, invs, know, rems, use, hand, drafts, calendars, mailbox, mail, supportMessages, grants, visits] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, role: users.role, createdAt: users.createdAt }).from(users).where(by(users)),
    db.select({ id: channels.id, kind: channels.kind, displayName: channels.displayName, active: channels.active, createdAt: channels.createdAt }).from(channels).where(by(channels)),
    db.select().from(customers).where(by(customers)),
    db.select().from(conversations).where(by(conversations)),
    db.select().from(services).where(by(services)),
    db.select().from(businessHours).where(by(businessHours)),
    db.select().from(appointments).where(by(appointments)),
    db.select().from(invoices).where(by(invoices)),
    db.select({ id: knowledgeChunks.id, title: knowledgeChunks.title, text: knowledgeChunks.text, createdAt: knowledgeChunks.createdAt }).from(knowledgeChunks).where(by(knowledgeChunks)),
    db.select().from(reminders).where(by(reminders)),
    db.select().from(usage).where(by(usage)),
    db.select().from(handoffs).where(by(handoffs)),
    db.select().from(replyDrafts).where(by(replyDrafts)),
    db.select({ userId: calendarConnections.userId, provider: calendarConnections.provider, account: calendarConnections.account, createdAt: calendarConnections.createdAt }).from(calendarConnections).where(by(calendarConnections)),
    db.select({ address: emailAccounts.address, provider: emailAccounts.provider, createdAt: emailAccounts.createdAt }).from(emailAccounts).where(by(emailAccounts)),
    db.select().from(emails).where(by(emails)),
    db.select().from(platformFeedback).where(by(platformFeedback)),
    db.select().from(supportGrants).where(by(supportGrants)),
    db.select({ grantId: supportVisits.grantId, adminEmail: supportVisits.adminEmail, createdAt: supportVisits.createdAt, endedAt: supportVisits.endedAt }).from(supportVisits).where(by(supportVisits)),
  ]);
  const msgs = convs.length
    ? await db.select({ id: messages.id, conversationId: messages.conversationId, role: messages.role, body: messages.body, createdAt: messages.createdAt })
        .from(messages).where(inArray(messages.conversationId, convs.map((c) => c.id)))
    : [];
  return {
    exportedAt: new Date().toISOString(), format: "wakeelak-export-v1",
    business, team, channels: chans, services: svc, hours, knowledge: know, customers: cust,
    conversations: convs, messages: msgs, handoffs: hand, appointments: appts, invoices: invs, reminders: rems, usage: use, unsentDrafts: drafts, calendars, mailbox, emails: mail,
    supportMessages, supportAccess: grants, supportVisits: visits,
  };
}

export class PlatformOwnerError extends Error {}

export async function runsThePlatform(businessId: string) {
  const [r] = await db.select({ id: users.id }).from(platformStaff).innerJoin(users, eq(users.id, platformStaff.userId))
    .where(and(eq(users.businessId, businessId), eq(platformStaff.owner, true))).limit(1);
  return !!r;
}

/** يحذف المحل وكل بياناته نهائياً (الجداول مرتبطة بـ ON DELETE CASCADE)، ويلغي اشتراك Stripe إن وُجد. */
export async function deleteBusiness(businessId: string) {
  // the platform would be left without its owner, and the next person to sign up would become it
  if (await runsThePlatform(businessId)) throw new PlatformOwnerError();
  // the mailbox first: a Google grant it shares with a calendar is then revoked with the calendar
  await disconnectEmail(businessId);
  await revokeCalendars({ businessId });
  const [b] = await db.select({ sub: businesses.stripeSubscriptionId, status: businesses.subscriptionStatus }).from(businesses).where(eq(businesses.id, businessId));
  if (b?.sub && b.status !== "canceled" && process.env.STRIPE_SECRET_KEY) await cancelSubscriptionNow(b.sub);
  await db.delete(businesses).where(eq(businesses.id, businessId));
}
