import { eq } from "drizzle-orm";
import { businesses, db } from "@wakeelak/db";

export async function getBusiness(businessId: string) {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return b ?? null;
}

export async function updateBusiness(businessId: string, values: {
  name: string; type: string; phone: string | null; timezone: string; currency: string; locale: string;
  tone: "friendly" | "formal"; agentInstructions: string | null;
}) {
  await db.update(businesses).set(values).where(eq(businesses.id, businessId));
}
