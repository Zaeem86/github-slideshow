import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, emails } from "@wakeelak/db";

export type EmailFilter = "all" | "customer" | "unwanted";
export const UNWANTED = ["spam", "newsletter"];

const FILTERS: Record<EmailFilter, SQL | undefined> = {
  all: undefined,
  customer: eq(emails.category, "customer"),
  unwanted: inArray(emails.category, UNWANTED),
};

export function listEmails(businessId: string, filter: EmailFilter) {
  return db.select({
    id: emails.id, fromName: emails.fromName, fromAddress: emails.fromAddress, subject: emails.subject, summary: emails.summary,
    preview: sql<string>`left(${emails.body}, 160)`, category: emails.category, automated: emails.automated, conversationId: emails.conversationId,
    receivedAt: emails.receivedAt, trashedAt: emails.trashedAt,
  }).from(emails).where(and(eq(emails.businessId, businessId), FILTERS[filter])).orderBy(desc(emails.receivedAt)).limit(100);
}

export async function unwantedIds(businessId: string) {
  const rows = await db.select({ id: emails.id }).from(emails)
    .where(and(eq(emails.businessId, businessId), FILTERS.unwanted, isNull(emails.trashedAt))).limit(100);
  return rows.map((r) => r.id);
}
