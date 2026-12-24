"use client";
import { useActionState } from "react";
import { tryAgentAction, type TryState } from "@/app/actions/knowledge";
import { useI18n } from "./I18n";

export function TryAgent() {
  const { t } = useI18n();
  const [state, action, pending] = useActionState<TryState, FormData>(tryAgentAction, null);
  return (
    <div>
      <form action={action}>
        <label>{t("kb.askLabel")}
          <input id="try-q" name="question" required maxLength={1000} placeholder={t("kb.askPh")} defaultValue={state?.question} />
        </label>
        <button className="btn" disabled={pending}>{pending ? t("kb.thinking") : t("kb.ask")}</button>
      </form>
      {state?.error && <p className="msg err" role="alert" style={{ marginTop: 12 }}>{state.error}</p>}
      {state?.answer && (
        <div style={{ marginTop: 14 }} className="thread">
          <div className="tm agent"><small>{t("kb.answer")}</small><div className="bubble">{state.answer}</div></div>
          {state.handoff && <p className="msg err" style={{ margin: 0 }}>{t("kb.wouldHandoff", { summary: state.handoff })}</p>}
          {!!state.tools?.length && (
            <details className="tools" open>
              <summary>{t("kb.toolsUsed")}</summary>
              {state.tools.map((tc, i) => (
                <div key={i} className="tool"><b>{tc.name}</b> <code dir="ltr">{JSON.stringify(tc.input)}</code><pre>{tc.output}</pre></div>
              ))}
            </details>
          )}
        </div>
      )}
    </div>
  );
}
