"use server";
import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addKnowledge, deleteKnowledge, loadBusinessContext, runAgent, splitPasted, type ToolCallLog } from "@wakeelak/agent";
import { userWith } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import type { FormState } from "@/lib/validation";
import { msg, translateMsg } from "@wakeelak/i18n";

const denied = async (): Promise<FormState> => ({ error: (await getT()).t("common.denied") });

const entrySchema = z.object({
  title: z.string().trim().max(200, msg("kb.titleLong")).optional().transform((v) => v || null),
  text: z.string().trim().min(3, msg("kb.textRequired")).max(3000, msg("kb.textLong")),
});

export async function addEntryAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("knowledge:manage");
  if (!user) return denied();
  const { t } = await getT();
  const p = entrySchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: translateMsg(t, p.error.issues[0]?.message ?? "common.invalid") };
  await addKnowledge(user.business.id, [p.data]);
  revalidatePath("/dashboard/knowledge");
  return { ok: t("kb.added") };
}

export async function pasteAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("knowledge:manage");
  if (!user) return denied();
  const { t } = await getT();
  const text = String(form.get("bulk") ?? "").slice(0, 50_000);
  const parts = splitPasted(text);
  if (!parts.length) return { error: t("kb.pasteEmpty") };
  await addKnowledge(user.business.id, parts.map((p) => ({ text: p, source: "paste" })));
  revalidatePath("/dashboard/knowledge");
  return { ok: t("kb.pasted", { count: parts.length }) };
}

export async function deleteEntryAction(form: FormData) {
  const user = await userWith("knowledge:manage");
  if (!user) return;
  await deleteKnowledge(user.business.id, String(form.get("id") ?? ""));
  revalidatePath("/dashboard/knowledge");
}

export type TryState = { question?: string; answer?: string; handoff?: string | null; tools?: ToolCallLog[]; error?: string } | null;

/** Try-it box: one question to the assistant without saving a conversation. */
export async function tryAgentAction(_: TryState, form: FormData): Promise<TryState> {
  const { t } = await getT();
  const user = await userWith("dashboard:view");
  if (!user) return { error: t("kb.signIn") };
  const question = String(form.get("question") ?? "").trim().slice(0, 1000);
  if (!question) return { error: t("kb.askRequired") };
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return { question, error: t("kb.noKey") };
  }
  const ctx = await loadBusinessContext(user.business.id);
  if (!ctx) return { error: t("common.notFound") };
  try {
    const r = await runAgent({ client: new Anthropic(), ctx, history: [{ role: "customer", body: question }] });
    return { question, answer: r.text, handoff: r.handoff?.summary ?? null, tools: r.toolCalls };
  } catch (e) {
    console.error("tryAgent", e);
    return { question, error: e instanceof Anthropic.APIError ? t("kb.apiError", { status: e.status ?? "" }) : t("kb.runFailed") };
  }
}
