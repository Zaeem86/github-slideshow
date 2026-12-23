import type { Metadata } from "next";
import { FEATURE_LABELS, PAID_PLANS, PLANS, type Feature } from "@wakeelak/agent";
import { stripeConfigured } from "@wakeelak/channels";
import { ActionForm } from "@/components/ActionForm";
import { Denied } from "@/components/Denied";
import { checkoutAction, portalAction } from "@/app/actions/billing";
import { requireUser } from "@/lib/auth";
import { billingOverview } from "@/lib/data/billing";
import { longDate as formatDate } from "@/lib/format";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "الاشتراك" };

const STATE_LABEL = {
  trialing: "تجربة مجانية", trial_ended: "انتهت التجربة", active: "فعّال", past_due: "تعذّر التجديد", suspended: "موقوف", canceled: "ملغى",
} as const;

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="meter">
      <div className="meter-head"><span>{label}</span><b>{used.toLocaleString("en-US")} / {max.toLocaleString("en-US")}</b></div>
      <div className="meter-bar" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
        <i style={{ width: `${pct}%` }} className={pct >= 90 ? "hot" : ""} />
      </div>
    </div>
  );
}

const ALL: Feature[] = ["whatsapp", "booking", "invoices"];

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "billing:manage")) return <Denied />;
  const { done } = await searchParams;
  const { business: b, ent, usage, members } = await billingOverview(user.business.id);
  const online = stripeConfigured();
  const subscribed = !!b.stripeSubscriptionId && ent.state !== "canceled" && ent.state !== "trial_ended";
  const tz = user.business.timezone;

  return (
    <>
      <h1>الاشتراك</h1>
      {done && <p className="msg ok" role="status">شكراً! سيظهر اشتراكك هنا خلال لحظات بعد تأكيد الدفع.</p>}

      <section className="card">
        <div className="plan-now">
          <div>
            <small>باقتك الحالية</small>
            <h2>{ent.plan.name} <span className={`tag ${ent.active ? "ok" : "bad"}`}>{STATE_LABEL[ent.state]}</span></h2>
            <p className="hint">
              {ent.state === "trialing" && `تنتهي التجربة ${formatDate(b.trialEndsAt, tz)} (${ent.trialDaysLeft} يوم متبقٍ).`}
              {ent.state === "trial_ended" && "انتهت التجربة. الوكيل والتذكيرات متوقفة حتى تختار باقة."}
              {ent.state === "active" && b.currentPeriodEnd && (b.subscriptionStatus === "canceled" ? `أُلغي الاشتراك ويبقى فعّالاً حتى ${formatDate(b.currentPeriodEnd, tz)}.` : `يتجدد ${formatDate(b.currentPeriodEnd, tz)}.`)}
              {ent.state === "past_due" && "تعذّر تحصيل التجديد. حدّث بطاقتك قبل أن يتوقف الوكيل."}
              {(ent.state === "suspended" || ent.state === "canceled") && "الوكيل والتذكيرات متوقفة. اختر باقة لإعادة تشغيلها."}
            </p>
          </div>
          {b.stripeCustomerId && online && (
            <ActionForm action={portalAction} submit="إدارة الاشتراك والبطاقة" pendingLabel="جارٍ الفتح…" />
          )}
        </div>
        <div className="meters">
          <Meter label="محادثات هذا الشهر" used={usage.conversations} max={ent.plan.conversations} />
          <Meter label="أعضاء الفريق" used={members} max={ent.plan.members} />
        </div>
        {usage.conversations >= ent.plan.conversations && (
          <p className="msg err">استُنفدت محادثات هذا الشهر: المحادثات الجديدة تذهب لصندوق المحادثات ليرد عليها الفريق.</p>
        )}
      </section>

      {!online && (
        <p className="msg warn">الدفع الإلكتروني غير مفعّل بعد في هذه النسخة. خلال الإطلاق التجريبي نفعّل الباقة لك مباشرة؛ راسلنا من زر «ملاحظاتك».</p>
      )}

      <div className="plans">
        {PAID_PLANS.map((id) => {
          const p = PLANS[id];
          const current = ent.plan.id === id && ent.active && ent.state !== "trialing";
          return (
            <section key={id} className={`card plan-card${id === "growth" ? " best" : ""}${current ? " current" : ""}`}>
              {id === "growth" && <span className="ribbon">الأنسب لمعظم المحلات</span>}
              <h2>{p.name}</h2>
              <div className="price">${p.priceUsd} <small>/ شهرياً</small></div>
              <p className="hint">{p.blurb}</p>
              <ul>
                <li>وكيل الردود وودجت الموقع</li>
                <li>{p.conversations.toLocaleString("en-US")} محادثة شهرياً</li>
                <li>حتى {p.members} أعضاء</li>
                {ALL.map((f) => <li key={f} className={p.features.includes(f) ? "" : "no"}>{FEATURE_LABELS[f]}</li>)}
              </ul>
              {current ? <p className="tag ok">باقتك الحالية</p>
                : subscribed ? <p className="hint">للتغيير: «إدارة الاشتراك»</p>
                : (
                  <ActionForm action={checkoutAction} submit={`اشترك في ${p.name}`} pendingLabel="جارٍ التحويل للدفع…">
                    <input type="hidden" name="plan" value={id} />
                  </ActionForm>
                )}
            </section>
          );
        })}
      </div>
      <p className="hint">الأسعار بالدولار وتشمل استهلاك الذكاء الاصطناعي. يمكنك الإلغاء في أي وقت ويبقى الاشتراك حتى نهاية المدة المدفوعة.</p>
    </>
  );
}
