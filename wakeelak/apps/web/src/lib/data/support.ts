import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db, supportGrants, supportVisits, users } from "@wakeelak/db";

/** How long an owner can let support in, in hours. */
export const GRANT_HOURS = [1, 24, 72] as const;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** The grant in force for this business, if any. */
export async function activeGrant(businessId: string, now = new Date()) {
  const [g] = await db.select().from(supportGrants)
    .where(and(eq(supportGrants.businessId, businessId), isNull(supportGrants.revokedAt), gt(supportGrants.expiresAt, now)))
    .orderBy(desc(supportGrants.expiresAt)).limit(1);
  return g ?? null;
}

/** A new grant replaces the previous one, so the owner always sees a single end time. */
export async function grantSupport(businessId: string, userId: string, hours: number, now = new Date()) {
  const h = (GRANT_HOURS as readonly number[]).includes(hours) ? hours : GRANT_HOURS[0];
  await db.transaction(async (tx) => {
    await tx.update(supportGrants).set({ revokedAt: now }).where(and(eq(supportGrants.businessId, businessId), isNull(supportGrants.revokedAt)));
    await tx.insert(supportGrants).values({ businessId, grantedBy: userId, expiresAt: new Date(now.getTime() + h * 3_600_000) });
  });
}

/** Ends the access at once, including visits already open. */
export async function revokeSupport(businessId: string) {
  await db.update(supportGrants).set({ revokedAt: new Date() }).where(and(eq(supportGrants.businessId, businessId), isNull(supportGrants.revokedAt)));
}

/** Starts a visit under the business's grant. Null when the owner hasn't allowed it. */
export async function startVisit(businessId: string, adminEmail: string): Promise<{ token: string; expiresAt: Date } | null> {
  const g = await activeGrant(businessId);
  if (!g) return null;
  const token = randomBytes(32).toString("base64url");
  await db.insert(supportVisits).values({ businessId, grantId: g.id, adminEmail: adminEmail.toLowerCase(), tokenHash: sha256(token) });
  return { token, expiresAt: g.expiresAt };
}

/** The business a visit's token opens for this person, while the visit is open and the grant in force. */
export async function visitedBusiness(token: string, adminEmail: string, now = new Date()): Promise<{ businessId: string; until: Date } | null> {
  const [v] = await db.select({ businessId: supportVisits.businessId, until: supportGrants.expiresAt })
    .from(supportVisits)
    .innerJoin(supportGrants, eq(supportGrants.id, supportVisits.grantId))
    .where(and(
      eq(supportVisits.tokenHash, sha256(token)), eq(supportVisits.adminEmail, adminEmail.toLowerCase()), isNull(supportVisits.endedAt),
      isNull(supportGrants.revokedAt), gt(supportGrants.expiresAt, now),
    ))
    .limit(1);
  return v ?? null;
}

export async function endVisit(token: string) {
  await db.update(supportVisits).set({ endedAt: new Date() }).where(and(eq(supportVisits.tokenHash, sha256(token)), isNull(supportVisits.endedAt)));
}

/** The latest visits, for the owner to see. */
export function supportVisitLog(businessId: string, limit = 20) {
  return db.select({ id: supportVisits.id, adminEmail: supportVisits.adminEmail, at: supportVisits.createdAt, grantedBy: users.name })
    .from(supportVisits)
    .innerJoin(supportGrants, eq(supportGrants.id, supportVisits.grantId))
    .leftJoin(users, eq(users.id, supportGrants.grantedBy))
    .where(eq(supportVisits.businessId, businessId))
    .orderBy(desc(supportVisits.createdAt)).limit(limit);
}
