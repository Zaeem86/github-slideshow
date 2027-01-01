import { and, eq, sql } from "drizzle-orm";
import { encryptSecret } from "@wakeelak/channels";
import { businesses, channels, db } from "@wakeelak/db";

export async function whatsappChannel(businessId: string) {
  const [c] = await db.select({ id: channels.id, externalId: channels.externalId, displayName: channels.displayName, active: channels.active, config: channels.config })
    .from(channels).where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp"))).limit(1);
  return c ?? null;
}

export class NumberTakenError extends Error {}

/** يربط رقم واتساب بالمحل (أو يحدّث رمزه). الرقم الواحد لا يُربط بمحلين. */
export async function connectWhatsApp(businessId: string, input: { phoneNumberId: string; token: string; displayName: string; templateLanguage: string }) {
  await db.transaction(async (tx) => {
    const [other] = await tx.select({ businessId: channels.businessId }).from(channels)
      .where(and(eq(channels.kind, "whatsapp"), eq(channels.externalId, input.phoneNumberId))).limit(1);
    if (other && other.businessId !== businessId) throw new NumberTakenError();
    await tx.delete(channels).where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp")));
    await tx.insert(channels).values({
      businessId, kind: "whatsapp", externalId: input.phoneNumberId, tokenEncrypted: encryptSecret(input.token),
      displayName: input.displayName, config: { templateLanguage: input.templateLanguage }, active: true,
    });
  });
}

export async function disconnectWhatsApp(businessId: string) {
  // نبقي السجل (المحادثات مرتبطة به) ونوقفه ونحذف الرمز
  await db.update(channels).set({ active: false, tokenEncrypted: null }).where(and(eq(channels.businessId, businessId), eq(channels.kind, "whatsapp")));
}

export async function setRemindersEnabled(businessId: string, enabled: boolean) {
  await db.update(businesses).set({ remindersEnabled: enabled }).where(eq(businesses.id, businessId));
}

export async function calendarToken(businessId: string) {
  const [b] = await db.select({ t: businesses.calendarToken }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return b?.t ?? null;
}

export async function rotateCalendarToken(businessId: string) {
  await db.update(businesses)
    .set({ calendarToken: sql`replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')` })
    .where(eq(businesses.id, businessId));
}
