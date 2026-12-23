"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { enqueueInbound, enqueueOutbound } from "@wakeelak/queue";
import { userWith } from "@/lib/auth";
import { closeConversation, rateReply, returnToBot, staffReply, takeOver } from "@/lib/data/inbox";
import type { FormState } from "@/lib/validation";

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

const replySchema = z.object({ id: z.string().uuid(), body: z.string().trim().min(1, "اكتب الرد").max(2000, "الرد طويل جداً") });

export async function replyAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("inbox:reply");
  if (!user) return { error: "لا تملك صلاحية الرد." };
  const parsed = replySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "البيانات غير صحيحة" };
  const messageId = await staffReply(user.business.id, parsed.data.id, user.id, parsed.data.body);
  if (!messageId) return { error: "المحادثة مغلقة." };
  await enqueueOutbound(messageId); // يُرسل عبر واتساب إن كانت المحادثة منه
  refresh(parsed.data.id);
  return { ok: "أُرسل الرد." };
}
