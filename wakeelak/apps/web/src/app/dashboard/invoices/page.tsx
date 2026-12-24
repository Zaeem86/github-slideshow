import Link from "next/link";
import { localDate } from "@wakeelak/agent";
import { createInvoiceAction } from "@/app/actions/invoices";
import { ActionForm } from "@/components/ActionForm";
import { Denied } from "@/components/Denied";
import { ImportInvoices } from "@/components/ImportInvoices";
import { requireUser } from "@/lib/auth";
import { invoiceTotals, listInvoices, overdueByCustomer, type InvoiceFilter } from "@/lib/data/invoices";
import type { MessageKey } from "@wakeelak/i18n";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { daysLate, invoiceState } from "@/lib/invoice-labels";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.invoices");

const TABS: { key: InvoiceFilter; label: MessageKey; count?: "overdueCount" | "claimedCount" | "escalatedCount" }[] = [
  { key: "open", label: "inv.tabOpen" },
  { key: "overdue", label: "invState.overdue", count: "overdueCount" },
  { key: "claimed", label: "invState.claimed", count: "claimedCount" },
  { key: "escalated", label: "invState.escalated", count: "escalatedCount" },
  { key: "paid", label: "invState.paid" },
  { key: "all", label: "common.all" },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "invoices:manage")) return <Denied />;
  const { t: tr, locale } = await getT();
  const { date, money } = formatter(locale);
  const { timezone: tz, currency } = user.business;
  const f = (await searchParams).f;
  const filter: InvoiceFilter = TABS.some((x) => x.key === f) ? (f as InvoiceFilter) : "open";
  const now = new Date();
  const [list, t, overdue] = await Promise.all([listInvoices(user.business.id, filter, now), invoiceTotals(user.business.id, tz, now), overdueByCustomer(user.business.id, now)]);
  const today = localDate(now, tz);

  return (
    <>
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>{tr("nav.invoices")}</h1>
        <a className="btn ghost sm" href={`/api/invoices/export`} download>{tr("inv.export")}</a>
      </div>

      <div className="kpis">
        <div className="kpi"><span>{tr("inv.kpiOpen", { count: t.openCount })}</span><b>{money(t.outstanding, currency)}</b></div>
        <div className={t.overdueCount ? "kpi alert" : "kpi"}><span>{tr("inv.kpiOverdue", { count: t.overdueCount })}</span><b>{money(t.overdue, currency)}</b></div>
        <div className="kpi"><span>{tr("inv.kpiClaimed")}</span><b>{t.claimedCount}</b></div>
        <div className="kpi"><span>{tr("inv.kpiPaid")}</span><b>{money(t.paidMonth, currency)}</b></div>
      </div>

      {(t.claimedCount > 0 || t.escalatedCount > 0) && (
        <section className="card attention">
          {t.claimedCount > 0 && <p><Link href="/dashboard/invoices?f=claimed">{tr("inv.claimedCount", { count: t.claimedCount })}</Link>{tr("inv.claimedHint")}</p>}
          {t.escalatedCount > 0 && <p><Link href="/dashboard/invoices?f=escalated">{tr("inv.escalatedCount", { count: t.escalatedCount })}</Link>{tr("inv.escalatedHint")}</p>}
        </section>
      )}

      <nav className="tabs" aria-label={tr("inv.filter")}>
        {TABS.map((x) => (
          <Link key={x.key} href={`/dashboard/invoices?f=${x.key}`} aria-current={filter === x.key ? "page" : undefined}>
            {tr(x.label)}{x.count && t[x.count] ? <span className="count">{t[x.count]}</span> : null}
          </Link>
        ))}
      </nav>

      <section className="card" style={{ padding: 0 }}>
        {list.length === 0 ? <p className="empty" style={{ padding: 20 }}>{tr("inv.empty")}</p> : (
          <div className="scroll">
            <table className="inv-table">
              <thead><tr><th>{tr("inv.colNumber")}</th><th>{tr("inv.colCustomer")}</th><th>{tr("inv.colAmount")}</th><th>{tr("inv.colDue")}</th><th>{tr("inv.colStatus")}</th></tr></thead>
              <tbody>
                {list.map((i) => {
                  const [label, cls] = invoiceState(i, now);
                  const late = i.status === "open" && i.dueDate < now ? daysLate(i.dueDate, now) : 0;
                  return (
                    <tr key={i.id}>
                      <td><Link href={`/dashboard/invoices/${i.id}`}><b>#{i.number}</b></Link></td>
                      <td>{i.customer ?? tr("home.customer")}{!i.phone && <span className="small mute"> {tr("inv.noPhone")}</span>}</td>
                      <td><b>{money(i.amountMinor, currency)}</b></td>
                      <td>{localDate(i.dueDate, tz) === today ? tr("cal.today") : date(i.dueDate, tz)}{late > 0 && <span className="small" style={{ color: "var(--bad)" }}> · {tr("inv.daysLate", { count: late })}</span>}</td>
                      <td><span className={`st ${cls}`}>{tr(label)}</span></td>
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
          <h2>{tr("inv.overdueReport")}</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>{tr("inv.colCustomer")}</th><th>{tr("inv.colCount")}</th><th>{tr("inv.colTotal")}</th><th>{tr("inv.colOldest")}</th></tr></thead>
              <tbody>
                {overdue.map((o) => (
                  <tr key={o.customerId}>
                    <td><b>{o.customer ?? tr("home.customer")}</b>{o.phone && <span className="small mute" dir="ltr" style={{ marginInlineStart: 8 }}>{o.phone}</span>}</td>
                    <td>{o.count}</td>
                    <td><b>{money(o.total, currency)}</b></td>
                    <td>{date(o.oldest, tz)} <span className="small" style={{ color: "var(--bad)" }}>({tr("inv.days", { count: daysLate(o.oldest, now) })})</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))" }}>
        <section className="card">
          <h2>{tr("inv.new")}</h2>
          <ActionForm action={createInvoiceAction} submit={tr("inv.create")}>
            <div className="grid2">
              <label>{tr("f.customerName")}<input id="i-name" name="customerName" required minLength={2} maxLength={80} /></label>
              <label>{tr("cal.customerPhone")}<span className="hint">{tr("cal.customerPhoneHint")}</span><input id="i-phone" name="phone" dir="ltr" inputMode="tel" placeholder="+358 40…" /></label>
              <label>{tr("inv.amount", { currency })}<input id="i-amount" name="amount" required inputMode="decimal" dir="ltr" placeholder="850" /></label>
              <label>{tr("inv.dueDate")}<input id="i-due" name="dueDate" type="date" required defaultValue={today} /></label>
              <label>{tr("inv.number")}<span className="hint">{tr("inv.numberHint")}</span><input id="i-number" name="number" dir="ltr" maxLength={40} /></label>
              <label>{tr("inv.payUrl")}<span className="hint">{tr("inv.payUrlHint")}</span><input id="i-payurl" name="payUrl" type="url" dir="ltr" placeholder="https://" /></label>
            </div>
            <label>{tr("inv.description")}<input id="i-desc" name="description" maxLength={500} placeholder={tr("inv.descriptionPh")} /></label>
          </ActionForm>
        </section>
        <section className="card">
          <h2>{tr("inv.import")}</h2>
          <ImportInvoices />
        </section>
      </div>
    </>
  );
}
