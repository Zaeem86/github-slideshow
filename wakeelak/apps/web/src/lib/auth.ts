import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { businesses, db, platformStaff, pushSubscriptions, sessions, users, type Role } from "@wakeelak/db";
import { mayTouch } from "./data/platform-team";
import { visitedBusiness } from "./data/support";
import { can, type Action } from "./permissions";
import { knownPermissions, platformCan, type PlatformAccess } from "./platform";

const COOKIE = "wk_session";
/** Set while someone from the platform team looks at a business that allowed it (see src/proxy.ts). */
export const SUPPORT_COOKIE = "wk_support";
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
  if (token) {
    // this browser stops being notified for whoever signs out of it
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.sessionHash, sha256(token)));
    await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  }
  jar.delete(COOKIE);
}

/** The hash of this browser's session, to keep it when the account's other sessions are ended. */
export async function sessionHash() {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? sha256(token) : null;
}

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Dashboard language chosen by the user, or null */
  locale: string | null;
  business: { id: string; name: string; timezone: string; currency: string; locale: string; assistantName: string | null; backdrop: string; palette: string; internal: boolean };
  /** Rights over the platform itself, or null */
  platform: PlatformAccess | null;
  /** A support visit: the dashboard of another business, read-only. */
  support: { until: Date; adminName: string } | null;
};

/** المستخدم الحالي مع محله، أو null. مخزَّن مؤقتاً لكل طلب. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({
      id: users.id, name: users.name, email: users.email, role: users.role, locale: users.locale,
      bId: businesses.id, bName: businesses.name, tz: businesses.timezone, cur: businesses.currency, bLocale: businesses.locale, assistant: businesses.assistantName, backdrop: businesses.backdrop, palette: businesses.palette, internal: businesses.internal,
      pOwner: platformStaff.owner, pPermissions: platformStaff.permissions,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(businesses, eq(businesses.id, users.businessId))
    .leftJoin(platformStaff, eq(platformStaff.userId, users.id))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;
  const self: CurrentUser = {
    id: row.id, name: row.name, email: row.email, role: row.role, locale: row.locale, support: null,
    platform: row.pOwner === null ? null : { owner: row.pOwner, permissions: knownPermissions(row.pPermissions ?? []) },
    business: { id: row.bId, name: row.bName, timezone: row.tz, currency: row.cur, locale: row.bLocale, assistantName: row.assistant, backdrop: row.backdrop, palette: row.palette, internal: row.internal },
  };
  const visit = (await cookies()).get(SUPPORT_COOKIE)?.value;
  return visit ? supportView(self, visit) : self;
});

/**
 * What a support visit sees: the business as its owner does, minus billing and account deletion, in the
 * visitor's own language. Needs the visitor's own sign-in as well as the visit's token. A visit that has
 * ended goes to the exit route, which removes the cookie.
 */
async function supportView(admin: CurrentUser, token: string): Promise<CurrentUser> {
  // checked on every request: rights the owner takes away end an open visit at once
  const visit = platformCan(admin.platform, "support") ? await visitedBusiness(token, admin.email) : null;
  if (!visit || !(await mayTouch(admin.platform!, visit.businessId))) redirect("/api/support/exit");
  const [row] = await db
    .select({ id: users.id, name: users.name, email: users.email, bId: businesses.id, bName: businesses.name, tz: businesses.timezone, cur: businesses.currency, bLocale: businesses.locale, assistant: businesses.assistantName, backdrop: businesses.backdrop, palette: businesses.palette })
    .from(users)
    .innerJoin(businesses, eq(businesses.id, users.businessId))
    .where(and(eq(users.businessId, visit.businessId), eq(users.role, "owner")))
    .limit(1);
  if (!row) redirect("/api/support/exit");
  return {
    id: row.id, name: row.name, email: row.email, role: "admin", locale: admin.locale, platform: null,
    business: { id: row.bId, name: row.bName, timezone: row.tz, currency: row.cur, locale: row.bLocale, assistantName: row.assistant, backdrop: row.backdrop, palette: row.palette, internal: false },
    support: { until: visit.until, adminName: admin.name },
  };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** للإجراءات (Server Actions): يعيد المستخدم إن كان يملك الصلاحية، وإلا null. */
export async function userWith(action: Action): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  // a support visit changes nothing
  if (!user || user.support || !can(user.role, action)) return null;
  // the platform team's workspace is no shop: nothing to do there but look after one's own account
  return user.business.internal && action !== "dashboard:view" ? null : user;
}
