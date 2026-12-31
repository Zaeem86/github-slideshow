import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db, passwordResets, sessions, users } from "@wakeelak/db";
import { hashPassword, verifyPassword } from "@wakeelak/db/password";
import { isPlatformAdmin } from "../platform";
import { EmailTakenError } from "./accounts";
import { isUniqueViolation } from "./errors";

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

/**
 * Changes the sign-in address and returns the old one. Reset links already sent to the old address stop working.
 * Addresses are not verified by email, so one belonging to the platform's team is never accepted: the
 * platform's admin rights go by address.
 */
export async function changeEmail(userId: string, email: string, password: string) {
  const u = await checkPassword(userId, password);
  if (u.email.toLowerCase() === email.toLowerCase()) return null;
  if (isPlatformAdmin(email)) throw new EmailTakenError();
  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set({ email: sql`lower(${email})` }).where(eq(users.id, userId));
      await tx.delete(passwordResets).where(unusedResets(userId));
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
  return u.email;
}

/** Signs the account out everywhere except in `keepSession` (a session's hash). */
export async function changePassword(userId: string, current: string, next: string, keepSession: string | null) {
  await checkPassword(userId, current);
  const passwordHash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.delete(passwordResets).where(unusedResets(userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), keepSession ? ne(sessions.tokenHash, keepSession) : undefined));
  });
}
