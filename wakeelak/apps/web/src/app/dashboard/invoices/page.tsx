import Link from "next/link";
import { localDate } from "@wakeelak/agent";
import { createInvoiceAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { Denied } from "@/components/Denied";
import { ImportInvoices } from "@/components/ImportInvoices";
import { requireUser } from "@/lib/auth";
import { invoiceTotals, listInvoices, overdueByCustomer, type InvoiceFilter } from "@/lib/data/invoices";
import { date, money } from "@/lib/format";
import { daysLate, invoiceState } from "@/lib/invoice-labels";
import { can } from "@/lib/permissions";

export const metadata = { title: "الفواتير — وكيلك" };

const TABS: { key: InvoiceFilter; label: string; count?: "overdueCount" | "claimedCount" | "escalatedCount" }[] = [
  { key: "open", label: "غير مدفوعة" },
  { key: "overdue", label: "متأخرة", count: "overdueCount" },
  { key: "claimed", label: "ادعاء دفع", count: "claimedCount" },
  { key: "escalated", label: "تحتاج متابعتك", count: "escalatedCount" },
  { key: "paid", label: "مدفوعة" },
  { key: "all", label: "الكل" },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "invoices:manage")) return <Denied />;
  const { timezone: tz, currency } = user.business;
  const f = (await searchParams).f;
  const filter: InvoiceFilter = TABS.some((t) => t.key === f) ? (f as InvoiceFilter) : "open";
  const now = new Date();
  const [list, t, overdue] = await Promise.all([listInvoices(user.business.id, filter, now), invoiceTotals(user.business.id, tz, now), overdueByCustomer(user.business.id, now)]);
  const today = localDate(now, tz);

  return (
    <>
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>الفواتير</h1>
        <a className="btn ghost sm" href={`/api/invoices/export`} download>تصدير CSV</a>
      </div>

      <div className="kpis">
        <div className="kpi"><span>غير مدفوع ({t.openCount})</span><b>{money(t.outstanding, currency)}</b></div>
        <div className={t.overdueCount ? "kpi alert" : "kpi"}><span>متأخر ({t.overdueCount})</span><b>{money(t.overdue, currency)}</b></div>
        <div className="kpi"><span>بانتظار تأكيدك</span><b>{t.claimedCount}</b></div>
        <div className="kpi"><span>حُصّل هذا الشهر</span><b>{money(t.paidMonth, currency)}</b></div>
      </div>

      {(t.claimedCount > 0 || t.escalatedCount > 0) && (
        <section className="card attention">
          {t.claimedCount > 0 && <p><Link href="/dashboard/invoices?f=claimed"><b>{t.claimedCount}</b> {t.claimedCount === 1 ? "عميل يقول إنه دفع" : "عملاء يقولون إنهم دفعوا"}</Link>: تحقق من وصول المبلغ ثم أكّد الدفع أو ارفضه.</p>}
          {t.escalatedCount > 0 && <p><Link href="/dashboard/invoices?f=escalated"><b>{t.escalatedCount}</b> {t.escalatedCount === 1 ? "فاتورة متأخرة" : "فواتير متأخرة"} أكثر من 7 أيام</Link>: توقف الوكيل عن تذكيرها، وتحتاج تواصلك المباشر.</p>}
        </section>
      )}

      <nav className="tabs" aria-label="تصفية الفواتير">
        {TABS.map((x) => (
          <Link key={x.key} href={`/dashboard/invoices?f=${x.key}`} aria-current={filter === x.key ? "page" : undefined}>
            {x.label}{x.count && t[x.count] ? <span className="count">{t[x.count]}</span> : null}
          </Link>
        ))}
      </nav>

      <section className="card" style={{ padding: 0 }}>
        {list.length === 0 ? <p className="empty" style={{ padding: 20 }}>لا فواتير هنا.</p> : (
          <div className="scroll">
            <table className="inv-table">
              <thead><tr><th>الرقم</th><th>العميل</th><th>المبلغ</th><th>الاستحقاق</th><th>الحالة</th></tr></thead>
              <tbody>
                {list.map((i) => {
                  const [label, cls] = invoiceState(i, now);
                  const late = i.status === "open" && i.dueDate < now ? daysLate(i.dueDate, now) : 0;
                  return (
                    <tr key={i.id}>
                      <td><Link href={`/dashboard/invoices/${i.id}`}><b>#{i.number}</b></Link></td>
                      <td>{i.customer ?? "عميل"}{!i.phone && <span className="small mute"> (بلا جوال)</span>}</td>
                      <td><b>{money(i.amountMinor, currency)}</b></td>
                      <td>{localDate(i.dueDate, tz) === today ? "اليوم" : date(i.dueDate, tz)}{late > 0 && <span className="small" style={{ color: "var(--bad)" }}> · متأخرة {late} {late === 1 ? "يوم" : late <= 10 ? "أيام" : "يوماً"}</span>}</td>
                      <td><span className={`st ${cls}`}>{label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {overdue.length > 0 && (
        <section className="card">
          <h2>تقرير المتأخرات حسب العميل</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>العميل</th><th>عدد الفواتير</th><th>المجموع</th><th>أقدم استحقاق</th></tr></thead>
              <tbody>
                {overdue.map((o) => (
                  <tr key={o.customerId}>
                    <td><b>{o.customer ?? "عميل"}</b>{o.phone && <span className="small mute" dir="ltr" style={{ marginInlineStart: 8 }}>{o.phone}</span>}</td>
                    <td>{o.count}</td>
                    <td><b>{money(o.total, currency)}</b></td>
                    <td>{date(o.oldest, tz)} <span className="small" style={{ color: "var(--bad)" }}>({daysLate(o.oldest, now)} يوم)</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))" }}>
        <section className="card">
          <h2>فاتورة جديدة</h2>
          <ActionForm action={createInvoiceAction} submit="إنشاء الفاتورة">
            <div className="grid2">
              <label>اسم العميل<input id="i-name" name="customerName" required minLength={2} maxLength={80} /></label>
              <label>جوال العميل<span className="hint">للتذكيرات على واتساب</span><input id="i-phone" name="phone" dir="ltr" inputMode="tel" placeholder="+9665…" /></label>
              <label>المبلغ ({currency})<input id="i-amount" name="amount" required inputMode="decimal" dir="ltr" placeholder="850" /></label>
              <label>تاريخ الاستحقاق<input id="i-due" name="dueDate" type="date" required defaultValue={today} /></label>
              <label>رقم الفاتورة<span className="hint">اتركه فارغاً للترقيم التلقائي</span><input id="i-number" name="number" dir="ltr" maxLength={40} /></label>
              <label>رابط دفع (اختياري)<span className="hint">من بوابتك: Tap أو Moyasar أو Stripe…</span><input id="i-payurl" name="payUrl" type="url" dir="ltr" placeholder="https://" /></label>
            </div>
            <label>الوصف<input id="i-desc" name="description" maxLength={500} placeholder="مثلاً: باقة العروس، دفعة أولى" /></label>
          </ActionForm>
        </section>
        <section className="card">
          <h2>استيراد من Excel</h2>
          <ImportInvoices />
        </section>
      </div>
    </>
  );
}
