import { and, asc, eq, isNull } from "drizzle-orm";
import { businessHours, businesses, db, services, type Business } from "@wakeelak/db";

export type BusinessContext = {
  business: Business;
  services: { name: string; priceMinor: number; durationMin: number; description: string | null }[];
  hours: { weekday: number; opens: string; closes: string }[];
};

export async function loadBusinessContext(businessId: string): Promise<BusinessContext | null> {
  const [business] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!business) return null;
  const svc = await db.select({ name: services.name, priceMinor: services.priceMinor, durationMin: services.durationMin, description: services.description })
    .from(services).where(and(eq(services.businessId, businessId), eq(services.active, true))).orderBy(asc(services.name));
  const hours = await db.select({ weekday: businessHours.weekday, opens: businessHours.opens, closes: businessHours.closes })
    .from(businessHours).where(and(eq(businessHours.businessId, businessId), isNull(businessHours.staffId))).orderBy(asc(businessHours.weekday));
  return { business, services: svc, hours };
}
