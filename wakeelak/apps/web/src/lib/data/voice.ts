import { and, asc, eq, ilike, isNotNull, sql } from "drizzle-orm";
import { usageMonth } from "@wakeelak/agent";
import { customers, db, usage } from "@wakeelak/db";

/** The one customer whose name fits what was said; nobody when there are none or several. */
export async function matchCustomer(businessId: string, said: string) {
  const name = said.trim().replace(/[\\%_]/g, "\\$&");
  if (name.length < 2) return null;
  const found = await db.select({ email: customers.email, phone: customers.phone }).from(customers)
    .where(and(eq(customers.businessId, businessId), ilike(customers.name, `%${name}%`))).limit(2);
  return found.length === 1 ? found[0] : null;
}

export function customersWithEmail(businessId: string) {
  return db.select({ name: customers.name, email: customers.email }).from(customers)
    .where(and(eq(customers.businessId, businessId), isNotNull(customers.email))).orderBy(asc(customers.name)).limit(200);
}

export async function addTokens(businessId: string, used: { inputTokens: number; outputTokens: number }) {
  await db.insert(usage).values({ businessId, month: usageMonth(), ...used }).onConflictDoUpdate({
    target: [usage.businessId, usage.month],
    set: { inputTokens: sql`${usage.inputTokens} + ${used.inputTokens}`, outputTokens: sql`${usage.outputTokens} + ${used.outputTokens}` },
  });
}
