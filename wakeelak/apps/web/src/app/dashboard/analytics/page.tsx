import Link from "next/link";
import type { T } from "@wakeelak/i18n";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { analytics, RANGE_DAYS } from "@/lib/data/analytics";
import { formatter, type Formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { HANDOFF_REASON } from "@/lib/labels";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.analytics");
export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** Daily bars for one series: one colour, a tooltip on hover, and a table alternative. */
function DailyChart({ data, t, f }: { data: { day: string; conversations: number }[]; t: T; f: Formatter }) {
  const dayLabel = (iso: string) => f.day(iso, "short");
  const max = Math.max(1, ...data.map((d) => d.conversations));
  const total = data.reduce((s, d) => s + d.conversations, 0);
  const peak = data.reduce((p, d) => (d.conversations > p.conversations ? d : p), data[0]);
  const ticks = [max, Math.round(max / 2), 0].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <figure className="chart" aria-label={t("an.chartLabel", { days: RANGE_DAYS, total, peak: peak.conversations, day: dayLabel(peak.day) })}>
      <div className="chart-plot">
        <div className="chart-y" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>{t}</span>)}</div>
        <div className="chart-bars">
          {ticks.map((t) => <i key={t} className="grid" style={{ bottom: `${(t / max) * 100}%` }} aria-hidden="true" />)}
          {data.map((d) => (
            <div key={d.day} className="bar-slot" tabIndex={0} aria-label={`${dayLabel(d.day)}: ${t("an.convs", { count: d.conversations })}`}>
              <span className="bar" style={{ height: `${(d.conversations / max) * 100}%` }} />
              <span className="tip" role="tooltip">{dayLabel(d.day)}<b>{t("an.convs", { count: d.conversations })}</b></span>
            </div>
          ))}
        </div>
      </div>
      <div className="chart-x" aria-hidden="true"><span>{dayLabel(data[0].day)}</span><span>{dayLabel(data[Math.floor(data.length / 2)].day)}</span><span>{t("cal.today")}</span></div>
      <details className="chart-table">
        <summary>{t("an.asTable")}</summary>
        <div className="scroll"><table><thead><tr><th>{t("an.day")}</th><th>{t("an.newConvs")}</th><th>{t("an.customerMsgs")}</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td>{d.conversations}</td><td>{(d as { messages?: number }).messages ?? ""}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  );
}

export default async function AnalyticsPage() {
  const user = await requireUser();
  if (!can(user.role, "analytics:view")) return <Denied />;
  const { t, locale } = await getT();
  const f = formatter(locale);
  const a = await analytics(user.business.id, user.business.timezone);
  const cur = user.business.currency;
  const handledPct = pct(a.conv.agent_only, a.conv.total);
  const apptTotal = a.appts.by_agent + a.appts.by_staff;
  const maxReason = Math.max(1, ...a.reasons.map((r) => r.n));

  return (
    <>
      <div className="inline"><h1>{t("nav.analytics")}</h1><span className="hint">{t("an.lastDays", { count: RANGE_DAYS })}</span></div>

      <div className="kpis">
        <div className="kpi"><span>{t("an.newConvs")}</span><b>{a.conv.total}</b></div>
        <div className="kpi"><span>{t("an.agentOnly")}</span><b>{handledPct}%</b><small>{t("an.ofTotal", { n: a.conv.agent_only, total: a.conv.total })}</small></div>
        <div className="kpi"><span>{t("an.agentAppts")}</span><b>{a.appts.by_agent}</b><small>{t("an.ofAppts", { count: apptTotal })}</small></div>
        <div className="kpi"><span>{t("an.collected")}</span><b>{f.money(a.inv.collected, cur)}</b><small>{t("an.invoicesCount", { count: a.inv.paid })}</small></div>
      </div>

      <section className="card">
        <h2>{t("an.daily")}</h2>
        <DailyChart data={a.daily} t={t} f={f} />
      </section>

      <div className="cols">
        <section className="card">
          <h2>{t("an.handoffs")}</h2>
          {!a.reasons.length ? <p className="hint">{t("an.noHandoffs")}</p> : (
            <ul className="hbars">
              {a.reasons.map((r) => (
                <li key={r.reason}>
                  <span>{HANDOFF_REASON[r.reason] ? t(HANDOFF_REASON[r.reason]) : r.reason}</span>
                  <span className="hbar"><i style={{ width: `${(r.n / maxReason) * 100}%` }} /></span>
                  <b>{r.n}</b>
                </li>
              ))}
            </ul>
          )}
          {a.reasons.some((r) => r.reason === "unknown") && (
            <p className="hint">{t("an.unknownHint")} <Link href="/dashboard/knowledge">{t("nav.knowledge")}</Link></p>
          )}
        </section>

        <section className="card">
          <h2>{t("an.apptsRems")}</h2>
          <dl className="facts">
            <div><dt>{t("an.byAgent")}</dt><dd>{a.appts.by_agent}</dd></div>
            <div><dt>{t("an.byStaff")}</dt><dd>{a.appts.by_staff}</dd></div>
            <div><dt>{t("an.cancelled")}</dt><dd>{a.appts.cancelled}</dd></div>
            <div><dt>{t("an.noShow")}</dt><dd>{a.appts.no_show}</dd></div>
            <div><dt>{t("an.remSent")}</dt><dd>{a.rem.sent}</dd></div>
            <div><dt>{t("an.remFailed")}</dt><dd>{a.rem.failed}</dd></div>
          </dl>
        </section>

        <section className="card">
          <h2>{t("nav.invoices")}</h2>
          <dl className="facts">
            <div><dt>{t("an.paid")}</dt><dd>{a.inv.paid}</dd></div>
            <div><dt>{t("an.paidAfterReminder")}</dt><dd>{a.inv.after_reminder}{a.inv.paid ? ` (${pct(a.inv.after_reminder, a.inv.paid)}%)` : ""}</dd></div>
            <div><dt>{t("an.overdueNow")}</dt><dd>{a.inv.overdue_now}</dd></div>
          </dl>
        </section>
      </div>

      <section className="card">
        <h2>{t("an.ratings")}</h2>
        <p className="hint">{t("an.ratingsHint")}</p>
        <p><b>{a.rates.up}</b> 👍 · <b>{a.rates.down}</b> 👎</p>
        {a.badReplies.length > 0 && (
          <ul className="bad-replies">
            {a.badReplies.map((r) => (
              <li key={r.id}>
                {r.question && <p className="q"><small>{t("inbox.roleCustomer")}:</small> {r.question}</p>}
                <p className="r"><small>{t("inbox.roleAgent")}:</small> {r.reply}</p>
                <Link href={`/dashboard/inbox/${r.conversationId}`} className="small">{t("an.openConv")}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
