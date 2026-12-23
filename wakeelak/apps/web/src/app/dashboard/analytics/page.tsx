import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { analytics, RANGE_DAYS } from "@/lib/data/analytics";
import { money } from "@/lib/format";
import { HANDOFF_REASON } from "@/lib/labels";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "التقارير" };
export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dayLabel = (iso: string) => new Intl.DateTimeFormat("ar-u-ca-gregory-nu-latn", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** أعمدة يومية لسلسلة واحدة: لون واحد، تلميح عند المرور، وجدول بديل. */
function DailyChart({ data }: { data: { day: string; conversations: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.conversations));
  const total = data.reduce((s, d) => s + d.conversations, 0);
  const peak = data.reduce((p, d) => (d.conversations > p.conversations ? d : p), data[0]);
  const ticks = [max, Math.round(max / 2), 0].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <figure className="chart" aria-label={`محادثات جديدة يومياً، آخر ${RANGE_DAYS} يوماً: المجموع ${total}، الأعلى ${peak.conversations} يوم ${dayLabel(peak.day)}`}>
      <div className="chart-plot">
        <div className="chart-y" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>{t}</span>)}</div>
        <div className="chart-bars">
          {ticks.map((t) => <i key={t} className="grid" style={{ bottom: `${(t / max) * 100}%` }} aria-hidden="true" />)}
          {data.map((d) => (
            <div key={d.day} className="bar-slot" tabIndex={0} aria-label={`${dayLabel(d.day)}: ${d.conversations} محادثة`}>
              <span className="bar" style={{ height: `${(d.conversations / max) * 100}%` }} />
              <span className="tip" role="tooltip">{dayLabel(d.day)}<b>{d.conversations} محادثة</b></span>
            </div>
          ))}
        </div>
      </div>
      <div className="chart-x" aria-hidden="true"><span>{dayLabel(data[0].day)}</span><span>{dayLabel(data[Math.floor(data.length / 2)].day)}</span><span>اليوم</span></div>
      <details className="chart-table">
        <summary>عرض كجدول</summary>
        <div className="scroll"><table><thead><tr><th>اليوم</th><th>محادثات جديدة</th><th>رسائل العملاء</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td>{d.conversations}</td><td>{(d as { messages?: number }).messages ?? ""}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  );
}

export default async function AnalyticsPage() {
  const user = await requireUser();
  if (!can(user.role, "analytics:view")) return <Denied />;
  const a = await analytics(user.business.id, user.business.timezone);
  const cur = user.business.currency;
  const handledPct = pct(a.conv.agent_only, a.conv.total);
  const apptTotal = a.appts.by_agent + a.appts.by_staff;
  const maxReason = Math.max(1, ...a.reasons.map((r) => r.n));

  return (
    <>
      <div className="inline"><h1>التقارير</h1><span className="hint">آخر {RANGE_DAYS} يوماً</span></div>

      <div className="kpis">
        <div className="kpi"><span>محادثات جديدة</span><b>{a.conv.total}</b></div>
        <div className="kpi"><span>أنهاها الوكيل وحده</span><b>{handledPct}%</b><small>{a.conv.agent_only} من {a.conv.total}</small></div>
        <div className="kpi"><span>مواعيد حجزها الوكيل</span><b>{a.appts.by_agent}</b><small>من {apptTotal} موعداً</small></div>
        <div className="kpi"><span>حُصِّل</span><b>{money(a.inv.collected, cur)}</b><small>{a.inv.paid} فاتورة</small></div>
      </div>

      <section className="card">
        <h2>المحادثات الجديدة يومياً</h2>
        <DailyChart data={a.daily} />
      </section>

      <div className="cols">
        <section className="card">
          <h2>متى احتاج الوكيل موظفاً؟</h2>
          {!a.reasons.length ? <p className="hint">لم يحوّل الوكيل أي محادثة في هذه الفترة.</p> : (
            <ul className="hbars">
              {a.reasons.map((r) => (
                <li key={r.reason}>
                  <span>{HANDOFF_REASON[r.reason] ?? r.reason}</span>
                  <span className="hbar"><i style={{ width: `${(r.n / maxReason) * 100}%` }} /></span>
                  <b>{r.n}</b>
                </li>
              ))}
            </ul>
          )}
          {a.reasons.some((r) => r.reason === "unknown") && (
            <p className="hint">«سؤال بلا جواب» يعني معلومة ناقصة: أضفها في <Link href="/dashboard/knowledge">قاعدة المعرفة</Link> فيجيب عنها الوكيل لاحقاً.</p>
          )}
        </section>

        <section className="card">
          <h2>المواعيد والتذكيرات</h2>
          <dl className="facts">
            <div><dt>حجزها الوكيل</dt><dd>{a.appts.by_agent}</dd></div>
            <div><dt>حجزها الفريق</dt><dd>{a.appts.by_staff}</dd></div>
            <div><dt>أُلغيت</dt><dd>{a.appts.cancelled}</dd></div>
            <div><dt>لم يحضر العميل</dt><dd>{a.appts.no_show}</dd></div>
            <div><dt>تذكيرات أُرسلت</dt><dd>{a.rem.sent}</dd></div>
            <div><dt>تذكيرات تعذّر إرسالها</dt><dd>{a.rem.failed}</dd></div>
          </dl>
        </section>

        <section className="card">
          <h2>الفواتير</h2>
          <dl className="facts">
            <div><dt>دُفعت</dt><dd>{a.inv.paid}</dd></div>
            <div><dt>دُفعت بعد تذكير</dt><dd>{a.inv.after_reminder}{a.inv.paid ? ` (${pct(a.inv.after_reminder, a.inv.paid)}%)` : ""}</dd></div>
            <div><dt>متأخرة الآن</dt><dd>{a.inv.overdue_now}</dd></div>
          </dl>
        </section>
      </div>

      <section className="card">
        <h2>تقييم الردود</h2>
        <p className="hint">قيّم ردود الوكيل بـ 👍 أو 👎 من صفحة المحادثة. الردود الضعيفة تظهر هنا لتعرف ما يجب إضافته للمعرفة أو للتعليمات.</p>
        <p><b>{a.rates.up}</b> 👍 · <b>{a.rates.down}</b> 👎</p>
        {a.badReplies.length > 0 && (
          <ul className="bad-replies">
            {a.badReplies.map((r) => (
              <li key={r.id}>
                {r.question && <p className="q"><small>العميل:</small> {r.question}</p>}
                <p className="r"><small>الوكيل:</small> {r.reply}</p>
                <Link href={`/dashboard/inbox/${r.conversationId}`} className="small">فتح المحادثة ←</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
