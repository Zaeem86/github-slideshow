import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { businesses, db, sessions, users, type Role } from "@wakeelak/db";
import { can, type Action } from "./permissions";

const COOKIE = "wk_session";
const TTL_DAYS = 30;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** ينشئ جلسة جديدة ويضع الكوكي. نخزّن بصمة الرمز فقط، لا الرمز نفسه. */
export async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_DAYS * 86_400_000);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Dashboard language chosen by the user, or null */
  locale: string | null;
  business: { id: string; name: string; timezone: string; currency: string; locale: string };
};

/** المستخدم الحالي مع محله، أو null. مخزَّن مؤقتاً لكل طلب. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({
      id: users.id, name: users.name, email: users.email, role: users.role, locale: users.locale,
      bId: businesses.id, bName: businesses.name, tz: businesses.timezone, cur: businesses.currency, bLocale: businesses.locale,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id, name: row.name, email: row.email, role: row.role, locale: row.locale,
    business: { id: row.bId, name: row.bName, timezone: row.tz, currency: row.cur, locale: row.bLocale },
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** للإجراءات (Server Actions): يعيد المستخدم إن كان يملك الصلاحية، وإلا null. */
export async function userWith(action: Action): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user && can(user.role, action) ? user : null;
}
