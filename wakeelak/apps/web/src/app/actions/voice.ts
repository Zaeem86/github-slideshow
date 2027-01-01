"use server";
import Anthropic from "@anthropic-ai/sdk";
import { composeMessage, entitlements, type ComposeKind } from "@wakeelak/agent";
import { sendNewEmail } from "@wakeelak/channels";
import { userWith } from "@/lib/auth";
import { billingRow, planBlocks } from "@/lib/data/billing";
import { addTokens, matchCustomer } from "@/lib/data/voice";
import { getT } from "@/lib/i18n";
import { tooManyAttempts } from "@/lib/rate-limit";
import { composeSchema, newEmailSchema, parseForm, type FormState } from "@/lib/validation";

export type ComposeState = {
  error?: string;
  /** `id` changes with every draft, so the form starts again from it */
  draft?: { id: number; kind: ComposeKind; subject: string; body: string; to: string; phone: string };
} | null;

/** Writes the email or message the member described. Nothing is sent. */
export async function composeAction(_: ComposeState, form: FormData): Promise<ComposeState> {
  const { t } = await getT();
  const user = await userWith("inbox:reply");
  if (!user) return { error: t("common.denied") };
  const p = parseForm(composeSchema, form, t);
  if ("error" in p) return { error: p.error };
  const business = await billingRow(user.business.id);
  if (!entitlements(business).active) return { error: t("plan.inactive") };
  if (tooManyAttempts(`compose:${user.business.id}`, 30, 10 * 60_000)) return { error: t("vo.tooMany") };
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return { error: t("kb.noKey") };
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: user.business.timezone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  let result;
  try {
    result = await composeMessage(new Anthropic(), { business: { name: business.name, type: business.type }, ...p.data, today });
  } catch (e) {
    console.error("[voice] compose:", (e as Error).message);
    return { error: t("vo.composeFailed") };
  }
  await addTokens(user.business.id, result.usage);
  const d = result.draft;
  if (!d) return { error: t("vo.composeFailed") };
  const address = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.recipient) ? d.recipient.toLowerCase() : null;
  const who = address ? null : await matchCustomer(user.business.id, d.recipient);
  return { draft: { id: Date.now(), kind: p.data.kind, subject: d.subject, body: d.body, to: address ?? who?.email ?? "", phone: who?.phone ?? "" } };
}

/** Sends the reviewed email from the business's mailbox. */
export async function sendEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const { t } = await getT();
  const user = await userWith("email:manage");
  if (!user) return { error: t("common.denied") };
  const blocked = await planBlocks(user.business.id, "email");
  if (blocked) return { error: blocked };
  const p = parseForm(newEmailSchema, form, t);
  if ("error" in p) return { error: p.error };
  if (tooManyAttempts(`send:${user.business.id}`, 20, 10 * 60_000)) return { error: t("vo.tooMany") };
  try {
    const conversation = await sendNewEmail(user.business.id, { ...p.data, body: p.data.body.replace(/\r\n/g, "\n") });
    if (!conversation) return { error: t("vo.noMailbox") };
  } catch (e) {
    console.error("[voice] send:", (e as Error).message);
    return { error: t("vo.sendFailed") };
  }
  return { ok: t("vo.sent", { to: p.data.to }) };
}
