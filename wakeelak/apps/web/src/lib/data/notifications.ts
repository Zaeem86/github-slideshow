import { and, count, desc, eq, gt } from "drizzle-orm";
import { businesses, db, notifications, users } from "@wakeelak/db";
import type { NotifyEvent } from "@wakeelak/agent";

/** All functions taking businessId are limited to that business. */

export function listNotifications(businessId: string, limit = 50) {
  return db.select().from(notifications).where(eq(notifications.businessId, businessId)).orderBy(desc(notifications.createdAt)).limit(limit);
}

export async function seenAt(userId: string) {
  const [u] = await db.select({ at: users.notificationsSeenAt }).from(users).where(eq(users.id, userId)).limit(1);
  return u?.at ?? null;
}

export async function unreadCount(businessId: string, userId: string) {
  const since = await seenAt(userId);
  const [r] = await db.select({ n: count() }).from(notifications)
    .where(and(eq(notifications.businessId, businessId), since ? gt(notifications.createdAt, since) : undefined));
  return r.n;
}

export async function markSeen(userId: string) {
  await db.update(users).set({ notificationsSeenAt: new Date() }).where(eq(users.id, userId));
}

export async function setNotificationSettings(businessId: string, values: { notifyEvents: NotifyEvent[]; notifyWho: "managers" | "team" }) {
  await db.update(businesses).set(values).where(eq(businesses.id, businessId));
}
