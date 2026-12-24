import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { invoiceUrl, localDate } from "@wakeelak/agent";
import { markPaidAction, rejectClaimAction, voidInvoiceAction } from "@/app/actions/invoices";
import { CopyButton } from "@/components/CopyButton";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { getInvoice } from "@/lib/data/invoices";
import { formatter } from "@/lib/format";
import { translateMsg } from "@wakeelak/i18n";
import { getT } from "@/lib/i18n";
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
  const { t, locale } = await getT();
  const { date, money, time } = formatter(locale);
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
        <Link href="/dashboard/invoices" className="small">{t("inv.back")}</Link>
        <div className="inline" style={{ justifyContent: "space-between", marginTop: 4 }}>
          <h1 style={{ margin: 0 }}>{t("inv.title", { number: inv.number })}</h1>
          <span className={`st ${cls}`}>{t(label)}</span>
        </div>
      </div>

      {inv.status === "payment_claimed" && (
        <section className="card attention">
          <p style={{ marginTop: 0 }}><b>{t("inv.claimedTitle")}</b>{inv.claimedAt && <> ({date(inv.claimedAt, tz)} {time(inv.claimedAt, tz)})</>}{inv.claimNote && <>: «{inv.claimNote}»</>}</p>
          <p className="mute">{t("inv.claimedBody")}</p>
          <div className="inline">
            <Btn action={markPaidAction}>{t("inv.confirmPaid")}</Btn>
            <Btn action={rejectClaimAction} kind="ghost">{t("inv.rejectClaim")}</Btn>
          </div>
        </section>
      )}

      <section className="card inv-detail">
        <dl>
          <dt>{t("inv.colCustomer")}</dt><dd><b>{x.customer ?? t("home.customer")}</b>{x.phone ? <span className="small mute" dir="ltr" style={{ marginInlineStart: 8 }}>{x.phone}</span> : <span className="small mute"> {t("inv.noPhoneNoReminders")}</span>}{x.optOut && <span className="small mute"> · {t("inv.optedOut")}</span>}</dd>
          <dt>{t("inv.colAmount")}</dt><dd><b className="big">{money(inv.amountMinor, currency)}</b></dd>
          <dt>{t("inv.colDue")}</dt><dd>{date(inv.dueDate, tz)} ({localDate(inv.dueDate, tz)}){inv.status === "open" && inv.dueDate < now && <span style={{ color: "var(--bad)" }}> · {t("inv.daysLate", { count: daysLate(inv.dueDate, now) })}</span>}</dd>
          {inv.description && <><dt>{t("inv.description")}</dt><dd>{inv.description}</dd></>}
          {inv.paidAt && <><dt>{t("inv.paidAt")}</dt><dd>{date(inv.paidAt, tz)} {time(inv.paidAt, tz)}</dd></>}
          {inv.payUrl && <><dt>{t("inv.payLink")}</dt><dd><a href={inv.payUrl} target="_blank" rel="noreferrer" dir="ltr">{inv.payUrl}</a></dd></>}
          <dt>{t("inv.source")}</dt><dd>{inv.source === "import" ? t("inv.sourceImport") : t("inv.sourceManual")}</dd>
        </dl>
        <h2>{t("inv.pageTitle")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("inv.pageBody")}</p>
        <pre className="snippet" id="inv-link" dir="ltr">{link}</pre>
        <div className="inline"><CopyButton text={link} /><a className="btn ghost" href={link} target="_blank" rel="noreferrer">{t("inv.openPage")}</a></div>
      </section>

      {live && (
        <section className="card">
          <h2>{t("inv.actions")}</h2>
          <div className="inline">
            {inv.status === "open" && <Btn action={markPaidAction}>{t("inv.markPaid")}</Btn>}
            <Btn action={voidInvoiceAction} kind="danger">{t("inv.void")}</Btn>
          </div>
        </section>
      )}

      <section className="card">
        <h2>{t("inv.reminders")}</h2>
        {x.reminders.length === 0 ? <p className="empty">{x.phone ? t("inv.noReminders") : t("inv.noRemindersNoPhone")}</p> : (
          <ol className="timeline">
            {x.reminders.map((r) => (
              <li key={r.id} className={r.status}>
                <b>{INVOICE_REMINDER_LABEL[r.template] ? t(INVOICE_REMINDER_LABEL[r.template]) : r.template}</b>
                <span className="small mute">{date(r.sendAt, tz)} {time(r.sendAt, tz)}</span>
                <span className="small">{REMINDER_STATUS[r.status] ? t(REMINDER_STATUS[r.status]) : r.status}{r.note ? `: ${translateMsg(t, r.note)}` : ""}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
