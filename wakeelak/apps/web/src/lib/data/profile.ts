import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { businesses, db, emailChanges, passwordResets, sessions, users } from "@wakeelak/db";
import { hashPassword, verifyPassword } from "@wakeelak/db/password";
import { isPlatformAdmin } from "../platform";
import { EmailTakenError } from "./accounts";
import { isUniqueViolation } from "./errors";
import { hashToken, newToken } from "./tokens";

/** What a signed-in person changes about their own account. */

export class WrongPasswordError extends Error {}

async function checkPassword(userId: string, password: string) {
  const [u] = await db.select({ email: users.email, hash: users.passwordHash }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u || !(await verifyPassword(password, u.hash))) throw new WrongPasswordError();
  return u;
}

export async function setName(userId: string, name: string) {
  await db.update(users).set({ name }).where(eq(users.id, userId));
}

const unusedResets = (userId: string) => and(eq(passwordResets.userId, userId), isNull(passwordResets.usedAt));

export const EMAIL_CHANGE_MINUTES = 60;

export class ChangeInvalidError extends Error {}

/**
 * Asks to sign in with another address: returns the token to send there, or null if it is the current one.
 * Nothing changes until that link is used. An earlier request stops working.
 */
export async function requestEmailChange(userId: string, email: string, password: string) {
  const u = await checkPassword(userId, password);
  const next = email.toLowerCase();
  if (u.email.toLowerCase() === next) return null;
  // admin rights go by address, and signing up does not verify one: the team's addresses are not up for grabs
  if (isPlatformAdmin(next)) throw new EmailTakenError();
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, next)).limit(1);
  if (taken) throw new EmailTakenError();
  const { token, hash } = newToken();
  const values = { email: next, tokenHash: hash, expiresAt: new Date(Date.now() + EMAIL_CHANGE_MINUTES * 60_000) };
  await db.insert(emailChanges).values({ userId, ...values }).onConflictDoUpdate({ target: emailChanges.userId, set: values });
  return token;
}

const open = (token: string) => and(eq(emailChanges.tokenHash, hashToken(token)), gt(emailChanges.expiresAt, new Date()));

/** The address still waiting to be confirmed, if any. */
export async function pendingEmail(userId: string) {
  const [r] = await db.select({ email: emailChanges.email }).from(emailChanges)
    .where(and(eq(emailChanges.userId, userId), gt(emailChanges.expiresAt, new Date()))).limit(1);
  return r?.email ?? null;
}

export async function cancelEmailChange(userId: string) {
  await db.delete(emailChanges).where(eq(emailChanges.userId, userId));
}

/** What a confirmation link is for, or null when it no longer works. */
export async function emailChangeByToken(token: string) {
  const [r] = await db.select({ userId: emailChanges.userId, email: emailChanges.email, name: users.name, locale: users.locale, businessLocale: businesses.locale })
    .from(emailChanges).innerJoin(users, eq(users.id, emailChanges.userId)).innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(open(token)).limit(1);
  return r ?? null;
}

/**
 * Uses the link: the account now signs in with the new address. The password is asked again, so that
 * someone who received the link by a typing mistake can do nothing with it. Reset links already sent to the
 * old address stop working.
 */
export async function confirmEmailChange(token: string, password: string) {
  const change = await emailChangeByToken(token);
  if (!change) throw new ChangeInvalidError();
  const u = await checkPassword(change.userId, password);
  try {
    await db.transaction(async (tx) => {
      const [used] = await tx.delete(emailChanges).where(open(token)).returning({ email: emailChanges.email });
      if (!used) throw new ChangeInvalidError();
      await tx.update(users).set({ email: used.email }).where(eq(users.id, change.userId));
      await tx.delete(passwordResets).where(unusedResets(change.userId));
    });
  } catch (e) {
    // someone else signed up with the address while the link was waiting
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
  return { userId: change.userId, name: change.name, oldEmail: u.email, email: change.email };
}

/** Signs the account out everywhere except in `keepSession` (a session's hash). */
export async function changePassword(userId: string, current: string, next: string, keepSession: string | null) {
  await checkPassword(userId, current);
  const passwordHash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.delete(passwordResets).where(unusedResets(userId));
    // a new password also drops a change of address someone else may have asked for
    await tx.delete(emailChanges).where(eq(emailChanges.userId, userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), keepSession ? ne(sessions.tokenHash, keepSession) : undefined));
  });
}
