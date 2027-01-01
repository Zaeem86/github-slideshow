"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { approveDraft, ConversationBusyError, discardDraft } from "@wakeelak/agent";
import { enqueueInbound, enqueueOutbound } from "@wakeelak/queue";
import { userWith } from "@/lib/auth";
import { closeConversation, rateReply, returnToBot, staffReply, takeOver } from "@/lib/data/inbox";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";
import { msg, translateMsg } from "@wakeelak/i18n";

const id = (f: FormData) => String(f.get("id") ?? "");
const refresh = (cid: string) => { revalidatePath(`/dashboard/inbox/${cid}`); revalidatePath("/dashboard/inbox"); revalidatePath("/dashboard"); };

export async function rateReplyAction(form: FormData) {
  const user = await userWith("analytics:view");
  if (!user) return;
  const rating = form.get("rating") === "1" ? 1 : -1;
  const note = String(form.get("note") ?? "").trim().slice(0, 500) || null;
  const cid = await rateReply(user.business.id, user.id, String(form.get("messageId") ?? ""), rating, note);
  if (cid) { revalidatePath(`/dashboard/inbox/${cid}`); revalidatePath("/dashboard/analytics"); }
}

export async function takeOverAction(form: FormData) {
  const user = await userWith("inbox:reply");
  if (!user) return;
  await takeOver(user.business.id, id(form), user.id);
  refresh(id(form));
}

export async function returnToBotAction(form: FormData) {
  const user = await userWith("inbox:reply");
  if (!user) return;
  if (await returnToBot(user.business.id, id(form))) await enqueueInbound(id(form));
  refresh(id(form));
}

export async function closeAction(form: FormData) {
  const user = await userWith("inbox:reply");
  if (!user) return;
  await closeConversation(user.business.id, id(form));
  refresh(id(form));
}

const draftSchema = z.object({
  id: z.string().uuid(), draftId: z.string().uuid(),
  body: z.string().trim().min(1, msg("inbox.replyRequired")).max(2000, msg("inbox.replyLong")),
});

/** Sends the prepared reply (edited or not) and makes its calendar changes. */
export async function approveDraftAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("inbox:reply");
  if (!user) return { error: t("common.denied") };
  const parsed = draftSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: translateMsg(t, parsed.error.issues[0]?.message ?? "common.invalid") };
  let result;
  try {
    result = await approveDraft(user.business.id, parsed.data.draftId, parsed.data.body.replace(/\r\n/g, "\n"));
  } catch (e) {
    if (e instanceof ConversationBusyError) return { error: t("appr.busy") };
    throw e;
  }
  if (result.ok) await enqueueOutbound(result.messageId);
  refresh(parsed.data.id);
  if (result.ok) return { ok: t("inbox.sent") };
  return { error: t(result.why === "gone" ? "appr.gone" : result.why === "window" ? "appr.window" : "appr.actionFailed") };
}

export async function discardDraftAction(form: FormData) {
  const user = await userWith("inbox:reply");
  if (!user) return;
  await discardDraft(user.business.id, String(form.get("draftId") ?? ""));
  refresh(id(form));
}

const replySchema = z.object({ id: z.string().uuid(), body: z.string().trim().min(1, msg("inbox.replyRequired")).max(2000, msg("inbox.replyLong")) });

export async function replyAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("inbox:reply");
  if (!user) return { error: t("common.denied") };
  const parsed = replySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: translateMsg(t, parsed.error.issues[0]?.message ?? "common.invalid") };
  const messageId = await staffReply(user.business.id, parsed.data.id, user.id, parsed.data.body);
  if (!messageId) return { error: t("inbox.isClosed") };
  await enqueueOutbound(messageId); // sent over WhatsApp if the conversation came from there
  refresh(parsed.data.id);
  return { ok: t("inbox.sent") };
}
