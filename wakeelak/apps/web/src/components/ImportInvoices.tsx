"use client";
import { useActionState } from "react";
import { importInvoicesAction, type ImportState } from "@/app/actions/invoices";

export function ImportInvoices() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importInvoicesAction, null);
  return (
    <form action={action}>
      <label>ملف CSV
        <span className="hint">من Excel: ملف ← حفظ باسم ← «CSV UTF-8». الأعمدة: رقم الفاتورة، اسم العميل، الجوال، المبلغ، تاريخ الاستحقاق، الوصف، رابط الدفع.</span>
        <input id="imp-file" name="file" type="file" accept=".csv,text/csv" required />
      </label>
      <div className="inline">
        <button className="btn" disabled={pending}>{pending ? "جارٍ الاستيراد…" : "استيراد"}</button>
        <a className="btn ghost" href="/api/invoices/template" download>تحميل نموذج</a>
      </div>
      {state?.error && <p className="msg err" role="alert">{state.error}</p>}
      {state?.ok && <p className="msg ok" role="status">{state.ok}</p>}
      {!!state?.errors?.length && (
        <details className="import-errors" open>
          <summary>أسطر لم تُستورد ({state.errors.length})</summary>
          <ul>{state.errors.slice(0, 100).map((e) => <li key={e.line}>السطر {e.line}: {e.reason}</li>)}</ul>
        </details>
      )}
    </form>
  );
}
