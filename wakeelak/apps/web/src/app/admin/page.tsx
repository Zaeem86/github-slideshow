import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PAID_PLANS, PLANS } from "@wakeelak/agent";
import { extendTrialAction, resolveFeedbackAction, setPlanAction, suspendAction } from "@/app/actions/platform";
import { requireUser } from "@/lib/auth";
import { platformBusinesses, platformFeedbackList } from "@/lib/data/platform";
import { longDate } from "@/lib/format";
import { isPlatformAdmin } from "@/lib/platform";

export const metadata: Metadata = { title: "إدارة المنصة", robots: { index: false } };
export const dynamic = "force-dynamic";

const STATE = { trialing: "تجربة", trial_ended: "انتهت التجربة", active: "فعّال", past_due: "تعذّر التجديد", suspended: "موقوف", canceled: "ملغى" } as const;
const KIND = { idea: "اقتراح", bug: "مشكلة", praise: "شكر", other: "أخرى" } as Record<string, string>;
const TZ = "Asia/Riyadh";

function ago(d: Date | null) {
  if (!d) return "لا رسائل";
  const h = Math.floor((Date.now() - d.getTime()) / 3_600_000);
  if (h < 1) return "منذ أقل من ساعة";
  if (h < 48) return `منذ ${h} ساعة`;
  return `منذ ${Math.floor(h / 24)} يوماً`;
}

export default async function AdminPage() {
  const user = await requireUser();
  if (!isPlatformAdmin(user.email)) notFound();
  const [rows, feedback] = await Promise.all([platformBusinesses(), platformFeedbackList()]);
  const active = rows.filter((r) => r.ent.active).length;
  const paying = rows.filter((r) => r.ent.state === "active" || r.ent.state === "past_due").length;
  const quiet = rows.filter((r) => r.ent.active && (!r.lastMessage || Date.now() - r.lastMessage.getTime() > 7 * 86_400_000)).length;
  const open = feedback.filter((x) => !x.f.resolvedAt).length;

  return (
    <main className="main admin">
      <div className="inline"><h1>إدارة المنصة</h1><Link href="/dashboard">← لوحة محلي</Link></div>
      <div className="kpis">
        <div className="kpi"><span>المحلات</span><b>{rows.length}</b></div>
        <div className="kpi"><span>فعّالة</span><b>{active}</b></div>
        <div className="kpi"><span>مشتركة</span><b>{paying}</b></div>
        <div className={`kpi${quiet ? " alert" : ""}`}><span>بلا نشاط منذ 7 أيام</span><b>{quiet}</b></div>
      </div>

      <section className="card">
        <h2>المحلات</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>المحل</th><th>الحالة</th><th>محادثات الشهر</th><th>الإعداد</th><th>آخر نشاط</th><th>إجراءات</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.b.id} data-business={r.b.name}>
                  <td><b>{r.b.name}</b><br /><small className="hint">{r.owner ?? "—"} · {r.b.type}</small></td>
                  <td>
                    {r.ent.plan.name} <span className={`tag ${r.ent.active ? "ok" : "bad"}`}>{STATE[r.ent.state]}</span>
                    <br /><small className="hint">{r.ent.state === "trialing" || r.ent.state === "trial_ended" ? `التجربة حتى ${longDate(r.b.trialEndsAt, TZ)}` : r.b.currentPeriodEnd ? `حتى ${longDate(r.b.currentPeriodEnd, TZ)}` : ""}</small>
                  </td>
                  <td>{r.convs} / {r.ent.plan.conversations}</td>
                  <td className="setup">
                    <span className={r.services ? "y" : "n"}>خدمات</span>
                    <span className={r.knowledge ? "y" : "n"}>معرفة</span>
                    <span className={r.whatsapp ? "y" : "n"}>واتساب</span>
                    {r.openHandoffs > 0 && <span className="n">{r.openHandoffs} تحويل مفتوح</span>}
                  </td>
                  <td>{ago(r.lastMessage)}</td>
                  <td className="admin-actions">
                    <form action={extendTrialAction}><input type="hidden" name="id" value={r.b.id} /><input type="hidden" name="days" value="14" /><button className="btn ghost sm">تمديد التجربة 14 يوماً</button></form>
                    <form action={setPlanAction} className="inline-form">
                      <input type="hidden" name="id" value={r.b.id} />
                      <select name="plan" aria-label={`باقة ${r.b.name}`} defaultValue="growth">{PAID_PLANS.map((p) => <option key={p} value={p}>{PLANS[p].name}</option>)}</select>
                      <button className="btn ghost sm">تفعيل 30 يوماً</button>
                    </form>
                    {r.ent.active && <form action={suspendAction}><input type="hidden" name="id" value={r.b.id} /><button className="btn danger sm">إيقاف</button></form>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>ملاحظات المحلات {open > 0 && <span className="count">{open}</span>}</h2>
        {!feedback.length && <p className="hint">لا ملاحظات بعد.</p>}
        <ul className="feedback-list">
          {feedback.map(({ f, business, author }) => (
            <li key={f.id} className={f.resolvedAt ? "done" : ""}>
              <div><span className="tag">{KIND[f.kind] ?? f.kind}</span> <b>{business}</b> <small className="hint">{author ?? ""} · {longDate(f.createdAt, TZ)}{f.page ? ` · ${f.page}` : ""}</small></div>
              <p>{f.body}</p>
              {!f.resolvedAt && <form action={resolveFeedbackAction}><input type="hidden" name="id" value={f.id} /><button className="btn ghost sm">تمّت المعالجة</button></form>}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
