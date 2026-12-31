import { and, eq } from "drizzle-orm";
import { REVIEW_TEMPLATE } from "@wakeelak/agent";
import type { HandoffAlerts } from "@wakeelak/channels";
import { businesses, db, reminders } from "@wakeelak/db";
import { msg } from "@wakeelak/i18n";
import type { Backdrop, Palette } from "@/lib/backdrop";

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

export async function setBriefSettings(businessId: string, values: { dailyBriefEnabled: boolean; dailyBriefHour: number }) {
  await db.update(businesses).set(values).where(eq(businesses.id, businessId));
}

export async function setHandoffAlerts(businessId: string, handoffAlerts: HandoffAlerts) {
  await db.update(businesses).set({ handoffAlerts }).where(eq(businesses.id, businessId));
}

export async function setAssistantLook(businessId: string, values: { assistantName: string | null; backdrop: Backdrop; palette: Palette }) {
  await db.update(businesses).set(values).where(eq(businesses.id, businessId));
}

/** Turning review requests off also drops the ones still waiting to be sent. */
export async function setReviewSettings(businessId: string, values: { reviewRequestsEnabled: boolean; reviewUrl: string | null }) {
  await db.transaction(async (tx) => {
    await tx.update(businesses).set(values).where(eq(businesses.id, businessId));
    if (!values.reviewRequestsEnabled) {
      await tx.update(reminders).set({ status: "cancelled", note: msg("note.reviewOff") })
        .where(and(eq(reminders.businessId, businessId), eq(reminders.template, REVIEW_TEMPLATE), eq(reminders.status, "pending")));
    }
  });
}

export async function setApprovalMode(businessId: string, approvalMode: boolean) {
  await db.update(businesses).set({ approvalMode }).where(eq(businesses.id, businessId));
}
