/** Approval mode: a member of the team sends, edits or discards the reply the assistant prepared. */
import { and, desc, eq } from "drizzle-orm";
import { businesses, channels, conversations, customers, db, messages, replyDrafts, type DraftAction } from "@wakeelak/db";
import { entitlements } from "./plans";
import { withConversationLock } from "./process";
import { executeTool } from "./tools";

export type ApproveResult =
  | { ok: true; messageId: string }
  /** gone: already handled or replaced · window: WhatsApp's 24 hours have passed · action: a calendar change failed */
  | { ok: false; why: "gone" | "window" }
  | { ok: false; why: "action"; action: DraftAction };

const WINDOW_MS = 24 * 3_600_000;

async function findDraft(businessId: string, draftId: string) {
  const [d] = await db.select({
    draft: replyDrafts, status: conversations.status, customerId: customers.id, channel: channels.kind,
  }).from(replyDrafts)
    .innerJoin(conversations, eq(conversations.id, replyDrafts.conversationId))
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .leftJoin(channels, eq(channels.id, conversations.channelId))
    .where(and(eq(replyDrafts.id, draftId), eq(replyDrafts.businessId, businessId))).limit(1);
  return d ?? null;
}

/**
 * Makes the prepared calendar changes and saves the reply as a message (the caller queues it for delivery).
 * A reply the team edited is saved as theirs. If a change fails, nothing is sent and the draft stays.
 */
export async function approveDraft(businessId: string, draftId: string, body: string, now = new Date()): Promise<ApproveResult> {
  const found = await findDraft(businessId, draftId);
  if (!found) return { ok: false, why: "gone" };
  const conversationId = found.draft.conversationId;
  return withConversationLock(conversationId, async (): Promise<ApproveResult> => {
    const d = await findDraft(businessId, draftId); // again, now that nothing can replace it
    if (!d || d.status === "closed") return { ok: false, why: "gone" };
    if (d.channel === "whatsapp") {
      const [last] = await db.select({ at: messages.createdAt }).from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "customer")))
        .orderBy(desc(messages.createdAt)).limit(1);
      if (!last || now.getTime() - last.at.getTime() > WINDOW_MS) return { ok: false, why: "window" };
    }
    const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
    const ctx = { businessId, customerId: d.customerId, conversationId, features: entitlements(b, now).features, now, byStaff: true };
    // claim the draft, so a second click or a colleague can't send it too
    const [claimed] = await db.delete(replyDrafts).where(eq(replyDrafts.id, draftId)).returning();
    if (!claimed) return { ok: false, why: "gone" };
    for (const [i, action] of claimed.actions.entries()) {
      let failed: boolean;
      try {
        failed = !!(await executeTool(ctx, action.name, action.input)).isError;
      } catch (e) {
        console.error("[draft]", action.name, (e as Error).message);
        failed = true;
      }
      if (failed) {
        // put it back with what is still to be done
        await db.insert(replyDrafts).values({ ...claimed, actions: claimed.actions.slice(i) });
        return { ok: false, why: "action", action };
      }
    }
    const [m] = await db.insert(messages).values({
      businessId, conversationId, role: body === claimed.body ? "agent" : "staff", body,
      toolCalls: claimed.toolCalls,
    }).returning({ id: messages.id });
    await db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conversationId));
    return { ok: true, messageId: m.id };
  });
}

/** Throws the draft away: nothing is sent and no calendar change is made. */
export async function discardDraft(businessId: string, draftId: string): Promise<string | null> {
  const [d] = await db.delete(replyDrafts).where(and(eq(replyDrafts.id, draftId), eq(replyDrafts.businessId, businessId)))
    .returning({ conversationId: replyDrafts.conversationId });
  return d?.conversationId ?? null;
}
