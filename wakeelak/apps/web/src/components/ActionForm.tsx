"use client";
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import type { FormState } from "@/lib/validation";
import { useI18n } from "./I18n";

/**
 * نموذج يرسل إلى Server Action ويعرض رسالة النجاح أو الخطأ العائدة منه.
 * نرسل عبر onSubmit بدل action={...} حتى لا يمسح React الحقول عند الخطأ؛ نمسحها عند النجاح فقط.
 */
export function ActionForm({
  action, children, submit, className, pendingLabel, danger, keepOnSuccess,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  submit: string;
  className?: string;
  pendingLabel?: string;
  danger?: boolean;
  /** لا تُفرغ الحقول بعد النجاح (مثل نموذج الإعدادات) */
  keepOnSuccess?: boolean;
}) {
  const { t } = useI18n();
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && !keepOnSuccess) ref.current?.reset();
  }, [state, keepOnSuccess]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form ref={ref} onSubmit={onSubmit} className={className}>
      {children}
      {state?.error && <p className="msg err" role="alert">{state.error}</p>}
      {state?.ok && <p className="msg ok" role="status">{state.ok}</p>}
      <button type="submit" className={danger ? "btn danger" : "btn"} disabled={pending}>
        {pending ? (pendingLabel ?? t("form.saving")) : submit}
      </button>
    </form>
  );
}
