"use client";
import { useState } from "react";
import { sendFeedbackAction } from "@/app/actions/platform";
import { ActionForm } from "./ActionForm";

/** زر عائم لإرسال ملاحظة لفريق المنصة خلال الإطلاق التجريبي. */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  return (
    <div className="fb">
      {open && (
        <div className="fb-panel card" role="dialog" aria-label="أرسل ملاحظة لفريق وكيلك">
          <div className="fb-head"><b>ملاحظتك تهمنا</b><button type="button" className="link" onClick={() => setOpen(false)} aria-label="إغلاق">✕</button></div>
          <ActionForm action={sendFeedbackAction} submit="أرسل" pendingLabel="جارٍ الإرسال…">
            <label htmlFor="fb-kind">النوع</label>
            <select id="fb-kind" name="kind" defaultValue="idea">
              <option value="idea">اقتراح</option>
              <option value="bug">مشكلة</option>
              <option value="praise">شكر</option>
              <option value="other">أخرى</option>
            </select>
            <label htmlFor="fb-body">الملاحظة</label>
            <textarea id="fb-body" name="body" rows={4} required maxLength={2000} placeholder="ماذا أعجبك؟ ما الذي لم ينجح؟" />
          </ActionForm>
        </div>
      )}
      <button type="button" className="fb-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>ملاحظاتك</button>
    </div>
  );
}
