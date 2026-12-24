"use client";
import { useActionState } from "react";
import { importInvoicesAction, type ImportState } from "@/app/actions/invoices";
import { useI18n } from "./I18n";

export function ImportInvoices() {
  const { t } = useI18n();
  const [state, action, pending] = useActionState<ImportState, FormData>(importInvoicesAction, null);
  return (
    <form action={action}>
      <label>{t("imp.file")}
        <span className="hint">{t("imp.hint")}</span>
        <input id="imp-file" name="file" type="file" accept=".csv,text/csv" required />
      </label>
      <div className="inline">
        <button className="btn" disabled={pending}>{pending ? t("imp.importing") : t("imp.import")}</button>
        <a className="btn ghost" href="/api/invoices/template" download>{t("imp.template")}</a>
      </div>
      {state?.error && <p className="msg err" role="alert">{state.error}</p>}
      {state?.ok && <p className="msg ok" role="status">{state.ok}</p>}
      {!!state?.errors?.length && (
        <details className="import-errors" open>
          <summary>{t("imp.failedRows", { count: state.errors.length })}</summary>
          <ul>{state.errors.slice(0, 100).map((e) => <li key={e.line}>{t("imp.line", { line: e.line, reason: e.reason })}</li>)}</ul>
        </details>
      )}
    </form>
  );
}
