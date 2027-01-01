import { and, asc, eq, isNull } from "drizzle-orm";
import { businessHours, db, users } from "@wakeelak/db";

export type HoursInput = { weekday: number; opens: string; closes: string }[];

export async function getHours(businessId: string, staffId: string | null) {
  return db.select({ weekday: businessHours.weekday, opens: businessHours.opens, closes: businessHours.closes })
    .from(businessHours)
    .where(and(eq(businessHours.businessId, businessId), staffId ? eq(businessHours.staffId, staffId) : isNull(businessHours.staffId)))
    .orderBy(asc(businessHours.weekday), asc(businessHours.opens));
}

export async function allStaffHours(businessId: string) {
  return db.select({ staffId: businessHours.staffId, weekday: businessHours.weekday, opens: businessHours.opens, closes: businessHours.closes })
    .from(businessHours).where(eq(businessHours.businessId, businessId)).orderBy(asc(businessHours.weekday), asc(businessHours.opens));
}

/** يستبدل ساعات المحل (staffId = null) أو ساعات موظف. يعيد false إن لم يكن الموظف من هذا المحل. */
export async function setHours(businessId: string, staffId: string | null, rows: HoursInput): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (staffId) {
      const [u] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, staffId), eq(users.businessId, businessId))).limit(1);
      if (!u) return false;
    }
    await tx.delete(businessHours).where(and(eq(businessHours.businessId, businessId), staffId ? eq(businessHours.staffId, staffId) : isNull(businessHours.staffId)));
    if (rows.length) await tx.insert(businessHours).values(rows.map((r) => ({ businessId, staffId, ...r })));
    return true;
  });
}
