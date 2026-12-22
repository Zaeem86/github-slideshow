import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { invoiceUrl, localDate } from "@wakeelak/agent";
import { markPaidAction, rejectClaimAction, voidInvoiceAction } from "@/app/actions/invoices";
import { CopyButton } from "@/components/CopyButton";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { getInvoice } from "@/lib/data/invoices";
import { date, money, time } from "@/lib/format";
import { daysLate, INVOICE_REMINDER_LABEL, invoiceState, REMINDER_STATUS } from "@/lib/invoice-labels";
import { can } from "@/lib/permissions";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "invoices:manage")) return <Denied />;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const x = await getInvoice(user.business.id, id);
  if (!x) notFound();
  const { inv } = x;
  const { timezone: tz, currency } = user.business;
  const now = new Date();
  const [label, cls] = invoiceState(inv, now);
  const link = invoiceUrl(inv.publicToken);
  const live = inv.status === "open" || inv.status === "payment_claimed";
  const Btn = ({ action, children, kind = "" }: { action: (f: FormData) => Promise<void>; children: React.ReactNode; kind?: string }) => (
    <form action={action}><input type="hidden" name="id" value={inv.id} /><button className={`btn sm ${kind}`}>{children}</button></form>
  );

  return (
    <>
      <div>
        <Link href="/dashboard/invoices" className="small">→ كل الفواتير</Link>
        <div className="inline" style={{ justifyContent: "space-between", marginTop: 4 }}>
          <h1 style={{ margin: 0 }}>فاتورة #{inv.number}</h1>
          <span className={`st ${cls}`}>{label}</span>
        </div>
      </div>

      {inv.status === "payment_claimed" && (
        <section className="card attention">
          <p style={{ marginTop: 0 }}><b>العميل يقول إنه دفع</b>{inv.claimedAt && <> ({date(inv.claimedAt, tz)} {time(inv.claimedAt, tz)})</>}{inv.claimNote && <>: «{inv.claimNote}»</>}</p>
          <p className="mute">التذكيرات متوقفة. تحقق من حسابك ثم:</p>
          <div className="inline">
            <Btn action={markPaidAction}>وصل المبلغ: أكّد الدفع</Btn>
            <Btn action={rejectClaimAction} kind="ghost">لم يصل: أعدها مستحقة</Btn>
          </div>
        </section>
      )}

      <section className="card inv-detail">
        <dl>
          <dt>العميل</dt><dd><b>{x.customer ?? "عميل"}</b>{x.phone ? <span className="small mute" dir="ltr" style={{ marginInlineStart: 8 }}>{x.phone}</span> : <span className="small mute"> بلا جوال: لا تذكيرات</span>}{x.optOut && <span className="small mute"> · أوقف التذكيرات</span>}</dd>
          <dt>المبلغ</dt><dd><b className="big">{money(inv.amountMinor, currency)}</b></dd>
          <dt>الاستحقاق</dt><dd>{date(inv.dueDate, tz)} ({localDate(inv.dueDate, tz)}){inv.status === "open" && inv.dueDate < now && <span style={{ color: "var(--bad)" }}> · متأخرة {daysLate(inv.dueDate, now)} يوم</span>}</dd>
          {inv.description && <><dt>الوصف</dt><dd>{inv.description}</dd></>}
          {inv.paidAt && <><dt>دُفعت</dt><dd>{date(inv.paidAt, tz)} {time(inv.paidAt, tz)}</dd></>}
          {inv.payUrl && <><dt>رابط الدفع</dt><dd><a href={inv.payUrl} target="_blank" rel="noreferrer" dir="ltr">{inv.payUrl}</a></dd></>}
          <dt>المصدر</dt><dd>{inv.source === "import" ? "مستوردة من ملف" : "أُنشئت يدوياً"}</dd>
        </dl>
        <h2>صفحة الفاتورة للعميل</h2>
        <p className="mute" style={{ marginTop: 0 }}>هذا الرابط يصل للعميل في التذكيرات، ويعطيه الوكيل إياه إن سأل. يعرض المبلغ وطريقة الدفع وزر «حوّلت المبلغ».</p>
        <pre className="snippet" id="inv-link" dir="ltr">{link}</pre>
        <div className="inline"><CopyButton text={link} /><a className="btn ghost" href={link} target="_blank" rel="noreferrer">فتح الصفحة</a></div>
      </section>

      {live && (
        <section className="card">
          <h2>إجراءات</h2>
          <div className="inline">
            {inv.status === "open" && <Btn action={markPaidAction}>تسجيل كمدفوعة</Btn>}
            <Btn action={voidInvoiceAction} kind="danger">إلغاء الفاتورة</Btn>
          </div>
        </section>
      )}

      <section className="card">
        <h2>التذكيرات</h2>
        {x.reminders.length === 0 ? <p className="empty">لا تذكيرات مجدولة{!x.phone ? " (لا يوجد جوال للعميل)" : ""}.</p> : (
          <ol className="timeline">
            {x.reminders.map((r) => (
              <li key={r.id} className={r.status}>
                <b>{INVOICE_REMINDER_LABEL[r.template] ?? r.template}</b>
                <span className="small mute">{date(r.sendAt, tz)} {time(r.sendAt, tz)}</span>
                <span className="small">{REMINDER_STATUS[r.status] ?? r.status}{r.note ? `: ${r.note}` : ""}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
