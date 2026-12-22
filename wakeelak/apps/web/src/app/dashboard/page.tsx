import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDashboard } from "@/lib/data/dashboard";
import { date, money, time } from "@/lib/format";
import { can } from "@/lib/permissions";

export const metadata = { title: "الرئيسية — وكيلك" };

const APPT: Record<string, [string, string]> = {
  confirmed: ["مؤكد", "ok"], pending: ["بانتظار التأكيد", "warn"], completed: ["تم", "co"], no_show: ["لم يحضر", "bad"],
};
const REASON: Record<string, string> = {
  complaint: "شكوى", refund: "استرداد", payment_claim: "ادعاء دفع", unknown: "سؤال بلا جواب", customer_request: "طلب موظف", refusal: "رفض النموذج",
};

export default async function DashboardHome() {
  const user = await requireUser();
  const { timezone: tz, currency } = user.business;
  const { counts: c, appts, invs, handoffs } = await getDashboard(user.business.id, tz);
  const now = new Date();

  const steps = [
    { done: c.services > 0, text: "أضف خدماتك وأسعارها", href: "/dashboard/services" },
    { done: c.knowledge > 0, text: "علّم الوكيل عن محلك (قاعدة المعرفة)", href: "/dashboard/knowledge" },
    { done: c.widget > 0, text: "ركّب ودجت المحادثة في موقعك", href: "/dashboard/settings" },
    { done: c.members > 1, text: "أضف موظفيك", href: "/dashboard/team" },
    { done: c.hours > 0, text: "حدد ساعات العمل ليحجز الوكيل المواعيد", href: "/dashboard/hours" },
    { done: c.channels > 0, text: "اربط واتساب للأعمال", href: "/dashboard/settings#whatsapp" },
  ];
  const left = steps.filter((s) => !s.done).length;

  return (
    <>
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>أهلاً {user.name}</h1>
        <span className="mute">{date(now, tz)}</span>
      </div>

      <div className="kpis">
        <div className="kpi"><span>ردود الوكيل اليوم</span><b>{c.agentRepliesToday}</b></div>
        <div className="kpi"><span>مواعيد اليوم</span><b>{c.apptsToday}</b></div>
        <div className="kpi"><span>فواتير تستحق خلال 7 أيام</span><b>{c.dueThisWeek}</b></div>
        <div className={c.openHandoffs ? "kpi alert" : "kpi"}><span>تحتاج تدخلك</span><b>{c.openHandoffs}</b></div>
      </div>

      {left > 0 && can(user.role, "settings:edit") && (
        <section className="card">
          <h2>جهّز محلك ({steps.length - left} من {steps.length})</h2>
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
          <h2><Link href="/dashboard/calendar">مواعيد اليوم</Link></h2>
          {appts.length === 0 && <p className="empty">لا مواعيد اليوم.</p>}
          {appts.map((a) => (
            <div className="row" key={a.id}>
              <div><b>{time(new Date(a.startsAt), tz)}</b><small>{a.customer ?? "عميل"}{a.service ? ` — ${a.service}` : ""}</small></div>
              <span className={`st ${APPT[a.status]?.[1] ?? "co"}`}>{APPT[a.status]?.[0] ?? a.status}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>{can(user.role, "invoices:manage") ? <Link href="/dashboard/invoices">فواتير مفتوحة</Link> : "فواتير مفتوحة"}</h2>
          {invs.length === 0 && <p className="empty">لا فواتير مفتوحة.</p>}
          {invs.map((i) => {
            const due = new Date(i.dueDate);
            const [label, cls] = i.status === "payment_claimed" ? ["ادعاء دفع", "warn"] : due < now ? ["متأخرة", "bad"] : ["مستحقة", "co"];
            return (
              <div className="row" key={i.id}>
                <div>{can(user.role, "invoices:manage") ? <Link href={`/dashboard/invoices/${i.id}`}><b>#{i.number} — {i.customer ?? "عميل"}</b></Link> : <b>#{i.number} — {i.customer ?? "عميل"}</b>}<small>{money(i.amountMinor, currency)} · {date(due, tz)}</small></div>
                <span className={`st ${cls}`}>{label}</span>
              </div>
            );
          })}
          {c.overdue > 0 && <p className="small" style={{ color: "var(--bad)", margin: "8px 0 0" }}>{c.overdue} فاتورة متأخرة عن موعدها</p>}
        </section>
        <section className="card">
          <h2>محادثات حُوّلت إليك</h2>
          {handoffs.length === 0 && <p className="empty">لا شيء ينتظرك. الوكيل يتولى الأمر.</p>}
          {handoffs.map((h) => (
            <div className="row" key={h.id}>
              <div><Link href={`/dashboard/inbox/${h.conversationId}`}><b>{h.summary}</b></Link><small>{date(new Date(h.createdAt), tz)} · {time(new Date(h.createdAt), tz)}</small></div>
              <span className="st warn">{REASON[h.reason] ?? h.reason}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
