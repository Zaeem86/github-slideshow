import { and, asc, eq, not } from "drizzle-orm";
import { db, services } from "@wakeelak/db";

export function listServices(businessId: string) {
  return db.select().from(services).where(eq(services.businessId, businessId)).orderBy(asc(services.createdAt));
}

export async function createService(businessId: string, input: { name: string; priceMinor: number; durationMin: number }) {
  await db.insert(services).values({ businessId, ...input });
}

/** False when the business has no such service. Appointments already booked keep their times. */
export async function updateService(businessId: string, serviceId: string, input: { name: string; priceMinor: number; durationMin: number }) {
  const rows = await db.update(services).set(input)
    .where(and(eq(services.businessId, businessId), eq(services.id, serviceId))).returning({ id: services.id });
  return rows.length > 0;
}

export async function toggleService(businessId: string, serviceId: string) {
  await db.update(services).set({ active: not(services.active) })
    .where(and(eq(services.businessId, businessId), eq(services.id, serviceId)));
}

export async function deleteService(businessId: string, serviceId: string) {
  await db.delete(services).where(and(eq(services.businessId, businessId), eq(services.id, serviceId)));
}
