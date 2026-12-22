import { and, asc, eq } from "drizzle-orm";
import { db, sessions, users, type Role } from "@wakeelak/db";
import { hashPassword } from "@wakeelak/db/password";
import { isUniqueViolation } from "./errors";
import { EmailTakenError } from "./accounts";

/** كل الدوال هنا تأخذ businessId وتقيّد به، فلا يمكن لمحل أن يلمس أعضاء محل آخر. */

export function listMembers(businessId: string) {
  return db.select({ id: users.id, name: users.name, email: users.email, role: users.role, createdAt: users.createdAt })
    .from(users).where(eq(users.businessId, businessId)).orderBy(asc(users.createdAt));
}

export async function getMember(businessId: string, userId: string) {
  const [m] = await db.select({ id: users.id, role: users.role })
    .from(users).where(and(eq(users.businessId, businessId), eq(users.id, userId))).limit(1);
  return m ?? null;
}

export async function addMember(businessId: string, input: { name: string; email: string; password: string; role: Role }) {
  try {
    await db.insert(users).values({
      businessId, name: input.name, email: input.email, role: input.role, passwordHash: await hashPassword(input.password),
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
}

export async function setMemberRole(businessId: string, userId: string, role: Role) {
  await db.update(users).set({ role }).where(and(eq(users.businessId, businessId), eq(users.id, userId)));
}

export async function removeMember(businessId: string, userId: string) {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(users).where(and(eq(users.businessId, businessId), eq(users.id, userId))).returning({ id: users.id });
    if (gone.length) await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
}
