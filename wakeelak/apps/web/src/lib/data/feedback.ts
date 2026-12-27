import { and, desc, eq } from "drizzle-orm";
import { mailConfigured, sendMail } from "@wakeelak/channels";
import { businesses, db, platformFeedback, users } from "@wakeelak/db";
import { toLocale, translator, type MessageKey } from "@wakeelak/i18n";
import { feedbackEmail, replyEmail } from "../emails";
import { platformAdminEmails } from "../platform";

export const FEEDBACK_KINDS = ["idea", "bug", "praise", "other"] as const;
export const FEEDBACK_KIND_KEYS: Record<string, MessageKey> = { idea: "fb.idea", bug: "fb.bug", praise: "fb.praise", other: "fb.other" };

/** Emails every platform admin about a new message, in their language. Never fails the sender. */
export async function notifyAdmins(feedbackId: string, appUrl: string) {
  if (!mailConfigured()) return;
  const [row] = await db.select({ f: platformFeedback, author: users.name, email: users.email, business: businesses.name })
    .from(platformFeedback)
    .innerJoin(businesses, eq(businesses.id, platformFeedback.businessId))
    .leftJoin(users, eq(users.id, platformFeedback.userId))
    .where(eq(platformFeedback.id, feedbackId)).limit(1);
  if (!row) return;
  for (const to of platformAdminEmails()) {
    const [admin] = await db.select({ locale: users.locale }).from(users).where(eq(users.email, to)).limit(1);
    const locale = toLocale(admin?.locale);
    const kind = FEEDBACK_KIND_KEYS[row.f.kind] ?? "fb.other";
    try {
      await sendMail(feedbackEmail(locale, {
        to, author: row.author ?? "—", email: row.email ?? "—", business: row.business,
        kind: translator(locale)(kind), body: row.f.body, link: `${appUrl}/admin`,
      }));
    } catch (e) {
      console.error("[support] could not email", to, (e as Error).message);
    }
  }
}

/** Saves the platform team's answer, marks the message done and emails the author. */
export async function replyToFeedback(feedbackId: string, reply: string, appUrl: string): Promise<"sent" | "saved" | "failed" | "missing"> {
  const now = new Date();
  const [f] = await db.update(platformFeedback).set({ reply, repliedAt: now, resolvedAt: now }).where(eq(platformFeedback.id, feedbackId)).returning();
  if (!f) return "missing";
  if (!mailConfigured() || !f.userId) return "saved";
  const [u] = await db.select({ name: users.name, email: users.email, locale: users.locale, bLocale: businesses.locale })
    .from(users).innerJoin(businesses, eq(businesses.id, users.businessId)).where(eq(users.id, f.userId)).limit(1);
  if (!u) return "saved";
  try {
    await sendMail(replyEmail(toLocale(u.locale ?? u.bLocale), { to: u.email, name: u.name, message: f.body, reply, link: `${appUrl}/dashboard/support` }));
    return "sent";
  } catch (e) {
    console.error("[support] could not email the reply:", (e as Error).message);
    return "failed";
  }
}

/** The messages a member can see: the whole business's for those who run it, otherwise their own. */
export function messagesFor(businessId: string, userId: string, all: boolean, limit = 30) {
  return db.select({ f: platformFeedback, author: users.name })
    .from(platformFeedback)
    .leftJoin(users, eq(users.id, platformFeedback.userId))
    .where(and(eq(platformFeedback.businessId, businessId), all ? undefined : eq(platformFeedback.userId, userId)))
    .orderBy(desc(platformFeedback.createdAt)).limit(limit);
}
