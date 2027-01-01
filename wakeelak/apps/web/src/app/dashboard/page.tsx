import { holoTheme } from "@/lib/backdrop";
import Link from "next/link";
import { redirect } from "next/navigation";
import { translateMsg, type MessageKey } from "@wakeelak/i18n";
import { requireUser } from "@/lib/auth";
import { getDashboard } from "@/lib/data/dashboard";
import { waitingDrafts } from "@/lib/data/inbox";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { HANDOFF_REASON } from "@/lib/labels";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.home");

const APPT: Record<string, [MessageKey, string]> = {
  confirmed: ["appt.confirmed", "ok"], pending: ["appt.pending", "warn"], completed: ["appt.completed", "co"], no_show: ["appt.no_show", "bad"],
};

export default async function DashboardHome() {
  const user = await requireUser();
  if (user.business.internal) redirect("/admin");
  const { t, locale } = await getT();
  const f = formatter(locale);
  const { timezone: tz, currency } = user.business;
  const { counts: c, appts, invs, handoffs } = await getDashboard(user.business.id, tz);
  const drafts = await waitingDrafts(user.business.id);
  const now = new Date();

  const steps = [
    { done: c.services > 0, text: t("home.stepServices"), href: "/dashboard/services" },
    { done: c.knowledge > 0, text: t("home.stepKnowledge"), href: "/dashboard/knowledge" },
    { done: c.widget > 0, text: t("home.stepWidget"), href: "/dashboard/settings" },
    { done: c.members > 1, text: t("home.stepTeam"), href: "/dashboard/team" },
    { done: c.hours > 0, text: t("home.stepHours"), href: "/dashboard/hours" },
    { done: c.channels > 0, text: t("home.stepWhatsapp"), href: "/dashboard/settings#whatsapp" },
  ];
  const left = steps.filter((s) => !s.done).length;
  const customer = (name: string | null) => name ?? t("home.customer");

  return (
    <>
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>{t("home.hello", { name: user.name })}</h1>
        <span className="mute">{f.date(now, tz)}</span>
      </div>

      {holoTheme(user.business.backdrop) && <div className="holo-anchor" data-holo-anchor />}

      <div className="kpis">
        <div className="kpi"><span>{t("home.kpiReplies")}</span><b>{c.agentRepliesToday}</b></div>
        <div className="kpi"><span>{t("home.kpiAppts")}</span><b>{c.apptsToday}</b></div>
        <div className="kpi"><span>{t("home.kpiDue")}</span><b>{c.dueThisWeek}</b></div>
        <div className={c.openHandoffs ? "kpi alert" : "kpi"}><span>{t("home.kpiHandoffs")}</span><b>{c.openHandoffs}</b></div>
      </div>

      {drafts > 0 && (
        <p className="msg warn plan-banner" role="status"><span>{t("appr.homeWaiting", { count: drafts })}</span><Link href="/dashboard/inbox">{t("appr.review")}</Link></p>
      )}

      {left > 0 && can(user.role, "settings:edit") && (
        <section className="card">
          <h2>{t("home.setup", { done: steps.length - left, total: steps.length })}</h2>
          <ul className="check">
            {steps.map((s) => (
              <li key={s.text} className={s.done ? "done" : undefined}>
                <i aria-hidden="true" />
                {s.href && !s.done ? <Link href={s.href}>{s.text}</Link> : <span>{s.text}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="cols">
        <section className="card">
          <h2><Link href="/dashboard/calendar">{t("home.todayAppts")}</Link></h2>
          {appts.length === 0 && <p className="empty">{t("home.noAppts")}</p>}
          {appts.map((a) => (
            <div className="row" key={a.id}>
              <div><b>{f.time(new Date(a.startsAt), tz)}</b><small>{customer(a.customer)}{a.service ? ` — ${a.service}` : ""}</small></div>
              <span className={`st ${APPT[a.status]?.[1] ?? "co"}`}>{APPT[a.status] ? t(APPT[a.status][0]) : a.status}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>{can(user.role, "invoices:manage") ? <Link href="/dashboard/invoices">{t("home.openInvoices")}</Link> : t("home.openInvoices")}</h2>
          {invs.length === 0 && <p className="empty">{t("home.noInvoices")}</p>}
          {invs.map((i) => {
            const due = new Date(i.dueDate);
            const [label, cls]: [MessageKey, string] = i.status === "payment_claimed" ? ["invState.claimed", "warn"] : due < now ? ["invState.overdue", "bad"] : ["invState.open", "co"];
            const title = <b>#{i.number} — {customer(i.customer)}</b>;
            return (
              <div className="row" key={i.id}>
                <div>{can(user.role, "invoices:manage") ? <Link href={`/dashboard/invoices/${i.id}`}>{title}</Link> : title}<small>{f.money(i.amountMinor, currency)} · {f.date(due, tz)}</small></div>
                <span className={`st ${cls}`}>{t(label)}</span>
              </div>
            );
          })}
          {c.overdue > 0 && <p className="small" style={{ color: "var(--bad)", margin: "8px 0 0" }}>{t("home.overdueCount", { count: c.overdue })}</p>}
        </section>
        <section className="card">
          <h2>{t("home.handoffs")}</h2>
          {handoffs.length === 0 && <p className="empty">{t("home.noHandoffs")}</p>}
          {handoffs.map((h) => (
            <div className="row" key={h.id}>
              <div><Link href={`/dashboard/inbox/${h.conversationId}`}><b>{translateMsg(t, h.summary)}</b></Link><small>{f.date(new Date(h.createdAt), tz)} · {f.time(new Date(h.createdAt), tz)}</small></div>
              <span className="st warn">{HANDOFF_REASON[h.reason] ? t(HANDOFF_REASON[h.reason]) : h.reason}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
