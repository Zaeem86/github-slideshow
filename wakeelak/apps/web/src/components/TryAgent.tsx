"use client";
import { useActionState } from "react";
import { tryAgentAction, type TryState } from "@/app/actions/knowledge";

export function TryAgent() {
  const [state, action, pending] = useActionState<TryState, FormData>(tryAgentAction, null);
  return (
    <div>
      <form action={action}>
        <label>اسأل وكيلك كما يسأل العميل
          <input id="try-q" name="question" required maxLength={1000} placeholder="مثلاً: وين موقعكم؟ هل تقبلون الدفع بالبطاقة؟" defaultValue={state?.question} />
        </label>
        <button className="btn" disabled={pending}>{pending ? "الوكيل يفكر…" : "اسأل"}</button>
      </form>
      {state?.error && <p className="msg err" role="alert" style={{ marginTop: 12 }}>{state.error}</p>}
      {state?.answer && (
        <div style={{ marginTop: 14 }} className="thread">
          <div className="tm agent"><small>رد الوكيل</small><div className="bubble">{state.answer}</div></div>
          {state.handoff && <p className="msg err" style={{ margin: 0 }}>سيحوّل الوكيل هذه المحادثة لموظف: {state.handoff}</p>}
          {!!state.tools?.length && (
            <details className="tools" open>
              <summary>الأدوات التي استخدمها</summary>
              {state.tools.map((t, i) => (
                <div key={i} className="tool"><b>{t.name}</b> <code dir="ltr">{JSON.stringify(t.input)}</code><pre>{t.output}</pre></div>
              ))}
            </details>
          )}
        </div>
      )}
    </div>
  );
}
