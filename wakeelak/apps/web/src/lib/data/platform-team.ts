import { and, asc, eq, gt, or, sql } from "drizzle-orm";
import { businesses, db, platformInvites, platformStaff, users } from "@wakeelak/db";
import { hashPassword } from "@wakeelak/db/password";
import { knownPermissions, type PlatformPermission } from "../platform";
import { EmailTakenError } from "./accounts";
import { isUniqueViolation } from "./errors";
import { removeMember } from "./team";
import { hashToken, newToken } from "./tokens";

/** The platform's owner and their assistants. Everything that changes the team is for the owner only. */

export const PLATFORM_INVITE_DAYS = 7;
const expiry = () => new Date(Date.now() + PLATFORM_INVITE_DAYS * 86_400_000);

export class PlatformInviteInvalidError extends Error {}

/** The platform owner's own business: assistants have no say over it. */
export async function ownerBusinessId() {
  const [r] = await db.select({ id: users.businessId }).from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId)).where(eq(platformStaff.owner, true)).limit(1);
  return r?.id ?? null;
}

/** May this member of the platform team act on this business? */
export async function mayTouch(access: { owner: boolean }, businessId: string) {
  return access.owner || businessId !== (await ownerBusinessId());
}

export function listStaff() {
  return db.select({ id: users.id, name: users.name, email: users.email, owner: platformStaff.owner, permissions: platformStaff.permissions })
    .from(platformStaff).innerJoin(users, eq(users.id, platformStaff.userId))
    .orderBy(sql`${platformStaff.owner} desc`, asc(platformStaff.createdAt));
}

/** Who to email about something: the owner and the assistants allowed to handle it. */
export async function staffToNotify(permission: PlatformPermission) {
  return db.select({ email: users.email, locale: users.locale, bLocale: businesses.locale }).from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(or(eq(platformStaff.owner, true), sql`${permission} = any(${platformStaff.permissions})`));
}

/** The owner's row never matches: nobody changes or removes it here. */
const assistant = (userId: string) => and(eq(platformStaff.userId, userId), eq(platformStaff.owner, false));

export async function setAssistantPermissions(userId: string, permissions: readonly string[]) {
  await db.update(platformStaff).set({ permissions: knownPermissions(permissions) }).where(assistant(userId));
}

/** Removes the assistant and their account. */
export async function removeAssistant(userId: string) {
  const [a] = await db.select({ businessId: users.businessId, internal: businesses.internal }).from(platformStaff)
    .innerJoin(users, eq(users.id, platformStaff.userId))
    .innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(assistant(userId)).limit(1);
  if (!a) return;
  if (a.internal) await removeMember(a.businessId, userId);
  else await db.delete(platformStaff).where(assistant(userId));
}

/** Invites an assistant (inviting the same address again replaces the open invitation). Returns the link's token. */
export async function invitePlatformAssistant(input: { email: string; name: string; locale: string; permissions: readonly string[] }) {
  const email = input.email.toLowerCase();
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, email)).limit(1);
  if (taken) throw new EmailTakenError();
  const { token, hash } = newToken();
  const values = { name: input.name, locale: input.locale, permissions: knownPermissions(input.permissions), tokenHash: hash, expiresAt: expiry() };
  await db.insert(platformInvites).values({ email, ...values }).onConflictDoUpdate({ target: platformInvites.email, set: values });
  return token;
}

export function listPlatformInvites() {
  return db.select({ id: platformInvites.id, email: platformInvites.email, name: platformInvites.name, permissions: platformInvites.permissions, expiresAt: platformInvites.expiresAt })
    .from(platformInvites).orderBy(asc(platformInvites.createdAt));
}

export async function cancelPlatformInvite(id: string) {
  await db.delete(platformInvites).where(eq(platformInvites.id, id));
}

const openInvite = (token: string) => and(eq(platformInvites.tokenHash, hashToken(token)), gt(platformInvites.expiresAt, new Date()));

export async function platformInviteByToken(token: string) {
  const [i] = await db.select({ email: platformInvites.email, name: platformInvites.name, locale: platformInvites.locale })
    .from(platformInvites).where(openInvite(token)).limit(1);
  return i ?? null;
}

/**
 * Accepts an invitation with the password the assistant chose; the link works once. Their account lives in the
 * platform team's workspace, which is created for the first one: it has no customers, sends nothing and its
 * assistant never answers.
 */
export async function acceptPlatformInvite(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  try {
    return await db.transaction(async (tx) => {
      const [inv] = await tx.delete(platformInvites).where(openInvite(token)).returning();
      if (!inv) throw new PlatformInviteInvalidError();
      let [team] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.internal, true)).limit(1);
      team ??= (await tx.insert(businesses).values({
        name: "Wakeelak", type: "platform", internal: true, locale: inv.locale, subscriptionStatus: "canceled", trialEndsAt: new Date(),
        dailyBriefEnabled: false, remindersEnabled: false, invoiceRemindersEnabled: false, handoffAlerts: "off",
      }).returning({ id: businesses.id }))[0];
      const [u] = await tx.insert(users)
        .values({ businessId: team.id, name: inv.name, email: inv.email, role: "staff", locale: inv.locale, passwordHash })
        .returning({ id: users.id });
      await tx.insert(platformStaff).values({ userId: u.id, permissions: inv.permissions });
      return { userId: u.id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
}
