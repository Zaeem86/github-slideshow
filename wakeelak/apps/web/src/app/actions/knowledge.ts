"use server";
import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addKnowledge, deleteKnowledge, loadBusinessContext, runAgent, splitPasted, type ToolCallLog } from "@wakeelak/agent";
import { userWith } from "@/lib/auth";
import type { FormState } from "@/lib/validation";

const DENIED: FormState = { error: "لا تملك صلاحية هذا الإجراء." };

const entrySchema = z.object({
  title: z.string().trim().max(200, "العنوان طويل جداً").optional().transform((v) => v || null),
  text: z.string().trim().min(3, "اكتب المعلومة").max(3000, "النص أطول من 3000 حرف؛ استخدم «لصق نص طويل»"),
});

export async function addEntryAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("knowledge:manage");
  if (!user) return DENIED;
  const p = entrySchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "البيانات غير صحيحة" };
  await addKnowledge(user.business.id, [p.data]);
  revalidatePath("/dashboard/knowledge");
  return { ok: "أُضيفت المعلومة." };
}

export async function pasteAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await userWith("knowledge:manage");
  if (!user) return DENIED;
  const text = String(form.get("bulk") ?? "").slice(0, 50_000);
  const parts = splitPasted(text);
  if (!parts.length) return { error: "الصق نصاً أولاً." };
  await addKnowledge(user.business.id, parts.map((t) => ({ text: t, source: "paste" })));
  revalidatePath("/dashboard/knowledge");
  return { ok: `أُضيفت ${parts.length} فقرة.` };
}

export async function deleteEntryAction(form: FormData) {
  const user = await userWith("knowledge:manage");
  if (!user) return;
  await deleteKnowledge(user.business.id, String(form.get("id") ?? ""));
  revalidatePath("/dashboard/knowledge");
}

export type TryState = { question?: string; answer?: string; handoff?: string | null; tools?: ToolCallLog[]; error?: string } | null;

/** صندوق التجربة: سؤال واحد للوكيل دون حفظ محادثة. */
export async function tryAgentAction(_: TryState, form: FormData): Promise<TryState> {
  const user = await userWith("dashboard:view");
  if (!user) return { error: "سجّل الدخول أولاً." };
  const question = String(form.get("question") ?? "").trim().slice(0, 1000);
  if (!question) return { error: "اكتب سؤالاً." };
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return { question, error: "لم يُضبط مفتاح Claude API على الخادم (ANTHROPIC_API_KEY)." };
  }
  const ctx = await loadBusinessContext(user.business.id);
  if (!ctx) return { error: "المحل غير موجود." };
  try {
    const r = await runAgent({ client: new Anthropic(), ctx, history: [{ role: "customer", body: question }] });
    return { question, answer: r.text, handoff: r.handoff?.summary ?? null, tools: r.toolCalls };
  } catch (e) {
    console.error("tryAgent", e);
    return { question, error: e instanceof Anthropic.APIError ? `خطأ من Claude API (${e.status}).` : "تعذّر تشغيل الوكيل." };
  }
}
