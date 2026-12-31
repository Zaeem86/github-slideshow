import { eq, sql } from "drizzle-orm";
import { businesses, db, platformStaff, users } from "@wakeelak/db";
import { hashPassword, verifyPassword } from "@wakeelak/db/password";
import { currencyFor } from "../validation";
import { isUniqueViolation } from "./errors";

export class EmailTakenError extends Error {}

/** ينشئ محلاً جديداً ومالكه في معاملة واحدة. */
export async function createBusinessWithOwner(input: {
  businessName: string; businessType: string; timezone: string; locale?: string; ownerName: string; email: string; password: string;
  /** Version of the terms the owner accepted (LEGAL_VERSION) */
  termsVersion?: string;
}) {
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const [biz] = await tx.insert(businesses)
        .values({ name: input.businessName, type: input.businessType, timezone: input.timezone, locale: input.locale ?? "fi", currency: currencyFor(input.timezone),
          ...(input.termsVersion ? { termsVersion: input.termsVersion, termsAcceptedAt: new Date() } : {}) })
        .returning({ id: businesses.id });
      const [owner] = await tx.insert(users)
        .values({ businessId: biz.id, name: input.ownerName, email: input.email, passwordHash, role: "owner" })
        .returning({ id: users.id });
      // the very first account runs the platform: a unique index lets only one row be the owner's
      await tx.insert(platformStaff).values({ userId: owner.id, owner: true }).onConflictDoNothing();
      return { businessId: biz.id, userId: owner.id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new EmailTakenError();
    throw e;
  }
}

// بصمة ثابتة نتحقق منها عند عدم وجود المستخدم، حتى لا يكشف زمن الرد وجود البريد من عدمه
let dummyHash: Promise<string> | undefined;

/** يعيد معرف المستخدم إن صحت البيانات، وإلا null. */
export async function checkCredentials(email: string, password: string): Promise<string | null> {
  const [u] = await db.select({ id: users.id, hash: users.passwordHash })
    .from(users).where(eq(sql`lower(${users.email})`, email.toLowerCase())).limit(1);
  if (!u) {
    await verifyPassword(password, await (dummyHash ??= hashPassword("not-a-real-password")));
    return null;
  }
  return (await verifyPassword(password, u.hash)) ? u.id : null;
}
