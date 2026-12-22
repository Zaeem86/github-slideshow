import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { localDate } from "@wakeelak/agent";
import { publicClaimAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { publicInvoice } from "@/lib/data/invoices";
import { date, money } from "@/lib/format";

// الرابط سري: لا فهرسة، ولا يُرسل في Referer لمواقع الدفع الخارجية
export const metadata: Metadata = { title: "فاتورة", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const inv = await publicInvoice(token);
  if (!inv) notFound();
  const now = new Date();
  const tz = inv.timezone;
  const overdue = inv.status === "open" && inv.dueDate < now;
  const dueToday = localDate(inv.dueDate, tz) === localDate(now, tz);

  return (
    <main className="pubinv">
      <article className="card">
        <header>
          <span className="small mute">{inv.business}</span>
          <h1>فاتورة رقم {inv.number}</h1>
          {inv.customer && <p className="mute" style={{ margin: 0 }}>إلى: {inv.customer}</p>}
        </header>

        <div className="amount">
          <span>المبلغ</span>
          <b>{money(inv.amountMinor, inv.currency)}</b>
          <small className={overdue ? "late" : undefined}>
            {inv.status === "paid" ? "مدفوعة، شكراً لك" : inv.status === "void" ? "ملغاة" : dueToday ? "تستحق اليوم" : overdue ? `كانت مستحقة ${date(inv.dueDate, tz)}` : `تستحق ${date(inv.dueDate, tz)}`}
          </small>
        </div>
        {inv.description && <p>{inv.description}</p>}

        {inv.status === "paid" && <p className="msg ok">✓ استلمنا المبلغ. لا يلزمك شيء.</p>}
        {inv.status === "void" && <p className="msg ok">هذه الفاتورة ملغاة ولا تحتاج دفعاً.</p>}
        {inv.status === "payment_claimed" && <p className="msg ok">أبلغتنا أنك دفعت. سيتحقق {inv.business} من وصول المبلغ ويؤكد لك.</p>}

        {inv.status === "open" && (
          <>
            {inv.payUrl && <a className="btn pay" href={inv.payUrl} target="_blank" rel="noreferrer noopener">ادفع الآن</a>}
            {inv.paymentInstructions && (
              <section>
                <h2>{inv.payUrl ? "أو بالتحويل" : "طريقة الدفع"}</h2>
                <p className="instructions">{inv.paymentInstructions}</p>
              </section>
            )}
            {!inv.payUrl && !inv.paymentInstructions && <p className="mute">تواصل مع {inv.business}{inv.businessPhone ? ` على ${inv.businessPhone}` : ""} لمعرفة طريقة الدفع.</p>}
            <section className="claim">
              <h2>دفعت بالفعل؟</h2>
              <ActionForm action={publicClaimAction} submit="حوّلت المبلغ" pendingLabel="جارٍ الإرسال…">
                <input type="hidden" name="token" value={token} />
                <label>ملاحظة (اختياري)<span className="hint">مثل تاريخ التحويل أو اسم البنك</span><input id="claim-note" name="note" maxLength={300} /></label>
              </ActionForm>
            </section>
          </>
        )}
        {inv.businessPhone && <p className="small mute" style={{ marginBottom: 0 }}>للاستفسار: <span dir="ltr">{inv.businessPhone}</span></p>}
      </article>
      <p className="small mute" style={{ textAlign: "center" }}>مدعوم من وكيلك</p>
    </main>
  );
}
