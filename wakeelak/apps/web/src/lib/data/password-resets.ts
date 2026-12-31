import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { businesses, db, emailChanges, passwordResets, pushSubscriptions, sessions, users } from "@wakeelak/db";
import { hashPassword } from "@wakeelak/db/password";
import { hashToken, newToken } from "./tokens";

export const RESET_MINUTES = 60;

export class ResetInvalidError extends Error {}

/**
 * Starts a password reset for this email, if an account has it. Earlier unused links for the account stop working.
 * Returns null for an unknown email: the caller must answer the same either way.
 */
export async function createPasswordReset(email: string) {
  const [u] = await db.select({ id: users.id, name: users.name, email: users.email, locale: users.locale, businessLocale: businesses.locale })
    .from(users).innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(sql`lower(${users.email}) = lower(${email})`).limit(1);
  if (!u) return null;
  const { token, hash } = newToken();
  await db.transaction(async (tx) => {
    await tx.delete(passwordResets).where(and(eq(passwordResets.userId, u.id), isNull(passwordResets.usedAt)));
    await tx.insert(passwordResets).values({ userId: u.id, tokenHash: hash, expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) });
  });
  return { token, user: u };
}

const valid = (token: string) => and(eq(passwordResets.tokenHash, hashToken(token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date()));

export async function passwordResetIsValid(token: string) {
  const [r] = await db.select({ id: passwordResets.id }).from(passwordResets).where(valid(token)).limit(1);
  return !!r;
}

/** Sets the new password, uses up the link and signs the account out everywhere. */
export async function completePasswordReset(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(passwordResets).where(valid(token)).for("update").limit(1);
    if (!r) throw new ResetInvalidError();
    await tx.update(users).set({ passwordHash }).where(eq(users.id, r.userId));
    await tx.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, r.id));
    await tx.delete(sessions).where(eq(sessions.userId, r.userId));
    await tx.delete(emailChanges).where(eq(emailChanges.userId, r.userId));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, r.userId));
    return { userId: r.userId };
  });
}
