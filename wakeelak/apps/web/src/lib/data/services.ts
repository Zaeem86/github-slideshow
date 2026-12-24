import { and, asc, eq, not } from "drizzle-orm";
import { db, services } from "@wakeelak/db";

export function listServices(businessId: string) {
  return db.select().from(services).where(eq(services.businessId, businessId)).orderBy(asc(services.createdAt));
}

export async function createService(businessId: string, input: { name: string; priceMinor: number; durationMin: number }) {
  await db.insert(services).values({ businessId, ...input });
}

export async function toggleService(businessId: string, serviceId: string) {
  await db.update(services).set({ active: not(services.active) })
    .where(and(eq(services.businessId, businessId), eq(services.id, serviceId)));
}

export async function deleteService(businessId: string, serviceId: string) {
  await db.delete(services).where(and(eq(services.businessId, businessId), eq(services.id, serviceId)));
}
