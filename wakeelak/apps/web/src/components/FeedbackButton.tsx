"use client";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { sendFeedbackAction } from "@/app/actions/platform";
import { ActionForm } from "./ActionForm";
import { useI18n } from "./I18n";

/** Floating button to send a message to the platform team. */
export function FeedbackButton() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const path = usePathname();
  // the Support page has the same form
  if (path === "/dashboard/support") return null;
  return (
    <div className="fb">
      {open && (
        <div className="fb-panel card" role="dialog" aria-label={t("fb.dialog")}>
          <div className="fb-head"><b>{t("fb.title")}</b><button type="button" className="link" onClick={() => setOpen(false)} aria-label={t("common.close")}>✕</button></div>
          <ActionForm action={sendFeedbackAction} submit={t("fb.send")} pendingLabel={t("inbox.sending")}>
            <label htmlFor="fb-kind">{t("fb.kind")}</label>
            <select id="fb-kind" name="kind" defaultValue="idea">
              <option value="idea">{t("fb.idea")}</option>
              <option value="bug">{t("fb.bug")}</option>
              <option value="praise">{t("fb.praise")}</option>
              <option value="other">{t("fb.other")}</option>
            </select>
            <label htmlFor="fb-body">{t("fb.body")}</label>
            <textarea id="fb-body" name="body" rows={4} required maxLength={2000} placeholder={t("fb.placeholder")} />
          </ActionForm>
        </div>
      )}
      <button type="button" className="fb-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{t("fb.button")}</button>
    </div>
  );
}
