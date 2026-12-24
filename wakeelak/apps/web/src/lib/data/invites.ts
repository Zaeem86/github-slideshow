import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { entitlements, memberCount } from "@wakeelak/agent";
import { businesses, db, invitations, users, type Role } from "@wakeelak/db";
import { hashPassword } from "@wakeelak/db/password";
import { EmailTakenError } from "./accounts";
import { isUniqueViolation } from "./errors";
import { hashToken, newToken } from "./tokens";

/** All functions taking businessId are limited to that business. */

export const INVITE_DAYS = 7;
const expiry = () => new Date(Date.now() + INVITE_DAYS * 86_400_000);

export class InviteInvalidError extends Error {}
export class TeamFullError extends Error {}

async function emailHasAccount(email: string) {
  const [u] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = lower(${email})`).limit(1);
  return !!u;
}

export async function hasOpenInvitation(businessId: string, email: string) {
  const [i] = await db.select({ id: invitations.id }).from(invitations)
    .where(and(eq(invitations.businessId, businessId), sql`lower(${invitations.email}) = lower(${email})`, isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return !!i;
}

/**
 * Creates an invitation (inviting the same email again replaces the open one and sends a new link).
 * Returns the token for the link; it is not stored.
 */
export async function createInvitation(businessId: string, input: { email: string; name: string; role: Role; locale: string }, invitedBy: string | null) {
  if (await emailHasAccount(input.email)) throw new EmailTakenError();
  const { token, hash } = newToken();
  await db.transaction(async (tx) => {
    await tx.delete(invitations).where(and(eq(invitations.businessId, businessId), sql`lower(${invitations.email}) = lower(${input.email})`, isNull(invitations.acceptedAt)));
    await tx.insert(invitations).values({ businessId, ...input, tokenHash: hash, invitedBy, expiresAt: expiry() });
  });
  return token;
}

export function listOpenInvitations(businessId: string) {
  return db.select({ id: invitations.id, email: invitations.email, name: invitations.name, role: invitations.role, locale: invitations.locale, expiresAt: invitations.expiresAt })
    .from(invitations).where(and(eq(invitations.businessId, businessId), isNull(invitations.acceptedAt)))
    .orderBy(asc(invitations.createdAt));
}

/** A new link and a fresh expiry for an open invitation; the old link stops working. */
export async function renewInvitation(businessId: string, id: string) {
  const { token, hash } = newToken();
  const [inv] = await db.update(invitations).set({ tokenHash: hash, expiresAt: expiry() })
    .where(and(eq(invitations.businessId, businessId), eq(invitations.id, id), isNull(invitations.acceptedAt)))
    .returning({ email: invitations.email, name: invitations.name, locale: invitations.locale });
  return inv ? { token, ...inv } : null;
}

export async function cancelInvitation(businessId: string, id: string) {
  await db.delete(invitations).where(and(eq(invitations.businessId, businessId), eq(invitations.id, id), isNull(invitations.acceptedAt)));
}

/** The invitation behind a link, if the link is still valid. */
export async function invitationByToken(token: string) {
  const [inv] = await db.select({
    id: invitations.id, email: invitations.email, name: invitations.name, role: invitations.role, locale: invitations.locale,
    business: businesses.name,
  }).from(invitations).innerJoin(businesses, eq(businesses.id, invitations.businessId))
    .where(and(eq(invitations.tokenHash, hashToken(token)), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return inv ?? null;
}

/**
 * Accepts an invitation: creates the member's account with the password they chose. The link works once.
 * Re-checks the plan limit against actual members, in case the plan was lowered after the invitation.
 */
export async function acceptInvitation(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  try {
    return await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invitations)
        .where(and(eq(invitations.tokenHash, hashToken(token)), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
        .for("update").limit(1);
      if (!inv) throw new InviteInvalidError();
      const [b] = await tx.select().from(businesses).where(eq(businesses.id, inv.businessId)).limit(1);
      if ((await memberCount(inv.businessId, { includeInvites: false })) >= entitlements(b).plan.members) throw new TeamFullError();
      const [u] = await tx.insert(users)
        .values({ businessId: inv.businessId, name: inv.name, email: inv.email, role: inv.role, locale: inv.locale, passwordHash })
        .returning({ id: users.id });
      await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, inv.id));
      return { userId: u.id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
}
