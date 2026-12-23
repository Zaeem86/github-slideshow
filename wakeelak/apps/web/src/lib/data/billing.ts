import { eq } from "drizzle-orm";
import { assertCanAddMember, entitlements, featureError, monthUsage, memberCount, type Feature } from "@wakeelak/agent";
import { businesses, db } from "@wakeelak/db";

export async function billingRow(businessId: string) {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b) throw new Error("business not found");
  return b;
}

/** رسالة خطأ إن لم تكن الميزة في باقة المحل، وإلا null. */
export async function planBlocks(businessId: string, f: Feature): Promise<string | null> {
  const b = await billingRow(businessId);
  return entitlements(b).features.has(f) ? null : featureError(f, b);
}

export async function checkMemberLimit(businessId: string) {
  await assertCanAddMember(await billingRow(businessId));
}

export async function billingOverview(businessId: string) {
  const b = await billingRow(businessId);
  const [u, members] = await Promise.all([monthUsage(businessId), memberCount(businessId)]);
  return { business: b, ent: entitlements(b), usage: u, members };
}
