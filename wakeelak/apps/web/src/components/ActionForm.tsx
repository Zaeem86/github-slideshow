"use client";
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import type { FormState } from "@/lib/validation";
import { CopyButton } from "./CopyButton";
import { useI18n } from "./I18n";

/**
 * نموذج يرسل إلى Server Action ويعرض رسالة النجاح أو الخطأ العائدة منه.
 * نرسل عبر onSubmit بدل action={...} حتى لا يمسح React الحقول عند الخطأ؛ نمسحها عند النجاح فقط.
 */
export function ActionForm({
  action, children, submit, className, pendingLabel, danger, keepOnSuccess, buttonClass,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  submit: string;
  className?: string;
  pendingLabel?: string;
  danger?: boolean;
  /** لا تُفرغ الحقول بعد النجاح (مثل نموذج الإعدادات) */
  keepOnSuccess?: boolean;
  /** Replaces the submit button's classes (default "btn", or "btn danger") */
  buttonClass?: string;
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
      {state?.link && (
        <div className="copy-link">
          <input readOnly value={state.link} dir="ltr" aria-label={state.ok ?? state.error} onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={state.link} />
        </div>
      )}
      <button type="submit" className={buttonClass ?? (danger ? "btn danger" : "btn")} disabled={pending}>
        {pending ? (pendingLabel ?? t("form.saving")) : submit}
      </button>
    </form>
  );
}
