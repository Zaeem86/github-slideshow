import type Anthropic from "@anthropic-ai/sdk";

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
export type Scripted = { stop: string; content: Block[] };

/** عميل Claude وهمي يعيد ردوداً مكتوبة مسبقاً ويحفظ كل طلب وصله. */
export function fakeClaude(script: Scripted[] | ((req: Anthropic.Beta.MessageCreateParamsNonStreaming, n: number) => Scripted)) {
  const requests: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const client = {
    beta: {
      messages: {
        create: async (req: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
          // نسخة عميقة: الحلقة تعدّل مصفوفة messages بعد الطلب
          requests.push(structuredClone(req));
          const n = requests.length - 1;
          const s = typeof script === "function" ? script(req, n) : script[n];
          if (!s) throw new Error(`no scripted response #${n}`);
          return {
            id: `msg_${n}`, type: "message", role: "assistant", model: req.model, content: s.content,
            stop_reason: s.stop, stop_sequence: null, stop_details: null,
            usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

export const text = (t: string): Scripted => ({ stop: "end_turn", content: [{ type: "text", text: t }] });
export const tool = (name: string, input: unknown, id = `tu_${name}`): Scripted => ({ stop: "tool_use", content: [{ type: "tool_use", id, name, input }] });
