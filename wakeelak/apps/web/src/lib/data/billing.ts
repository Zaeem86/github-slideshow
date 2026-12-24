import { eq } from "drizzle-orm";
import { assertCanAddMember, entitlements, featureError, monthUsage, memberCount, type Feature } from "@wakeelak/agent";
import { businesses, db } from "@wakeelak/db";
import { translateMsg } from "@wakeelak/i18n";
import { getT } from "../i18n";

export async function billingRow(businessId: string) {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b) throw new Error("business not found");
  return b;
}

/** A translated error if the feature is not in the business's plan, otherwise null. */
export async function planBlocks(businessId: string, f: Feature): Promise<string | null> {
  const b = await billingRow(businessId);
  if (entitlements(b).features.has(f)) return null;
  return translateMsg((await getT()).t, featureError(f, b));
}

export async function checkMemberLimit(businessId: string) {
  await assertCanAddMember(await billingRow(businessId));
}

export async function billingOverview(businessId: string) {
  const b = await billingRow(businessId);
  const [u, members] = await Promise.all([monthUsage(businessId), memberCount(businessId)]);
  return { business: b, ent: entitlements(b), usage: u, members };
}
