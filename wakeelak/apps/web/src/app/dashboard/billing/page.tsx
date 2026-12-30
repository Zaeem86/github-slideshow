import { billingCurrency, FEATURE_LABELS, PAID_PLANS, PLANS, type Feature } from "@wakeelak/agent";
import { stripeConfigured } from "@wakeelak/channels";
import { ActionForm } from "@/components/ActionForm";
import { Denied } from "@/components/Denied";
import { checkoutAction, portalAction } from "@/app/actions/billing";
import { requireUser } from "@/lib/auth";
import { billingOverview } from "@/lib/data/billing";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { STATE_LABEL } from "@/lib/labels";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.billing");


function Meter({ label, used, max, fmt }: { label: string; used: number; max: number; fmt: (n: number) => string }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="meter">
      <div className="meter-head"><span>{label}</span><b>{fmt(used)} / {fmt(max)}</b></div>
      <div className="meter-bar" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
        <i style={{ width: `${pct}%` }} className={pct >= 90 ? "hot" : ""} />
      </div>
    </div>
  );
}

const ALL: Feature[] = ["whatsapp", "booking", "invoices", "email"];

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "billing:manage")) return <Denied />;
  const { done } = await searchParams;
  const { t, locale } = await getT();
  const f = formatter(locale);
  const formatDate = f.longDate;
  const { business: b, ent, usage, members } = await billingOverview(user.business.id);
  const online = stripeConfigured();
  const subscribed = !!b.stripeSubscriptionId && ent.state !== "canceled" && ent.state !== "trial_ended";
  const tz = user.business.timezone;

  return (
    <>
      <h1>{t("nav.billing")}</h1>
      {done && <p className="msg ok" role="status">{t("bill.thanks")}</p>}

      <section className="card">
        <div className="plan-now">
          <div>
            <small>{t("bill.current")}</small>
            <h2>{t(ent.plan.name)} <span className={`tag ${ent.active ? "ok" : "bad"}`}>{t(STATE_LABEL[ent.state])}</span></h2>
            <p className="hint">
              {ent.state === "trialing" && t("bill.trialEnds", { date: formatDate(b.trialEndsAt, tz), count: ent.trialDaysLeft ?? 0 })}
              {ent.state === "trial_ended" && t("bill.trialEndedBody")}
              {ent.state === "active" && b.currentPeriodEnd && (b.subscriptionStatus === "canceled" ? t("bill.canceledUntil", { date: formatDate(b.currentPeriodEnd, tz) }) : t("bill.renews", { date: formatDate(b.currentPeriodEnd, tz) }))}
              {ent.state === "past_due" && t("bill.pastDueBody")}
              {(ent.state === "suspended" || ent.state === "canceled") && t("bill.stoppedBody")}
            </p>
          </div>
          {b.stripeCustomerId && online && (
            <ActionForm action={portalAction} submit={t("bill.manage")} pendingLabel={t("bill.opening")} />
          )}
        </div>
        <div className="meters">
          <Meter label={t("bill.meterConvs")} used={usage.conversations} max={ent.plan.conversations} fmt={f.num} />
          <Meter label={t("bill.meterMembers")} used={members} max={ent.plan.members} fmt={f.num} />
        </div>
        {usage.conversations >= ent.plan.conversations && (
          <p className="msg err">{t("bill.exhausted")}</p>
        )}
      </section>

      {!online && (
        <p className="msg warn">{t("bill.offline")}</p>
      )}

      <div className="plans">
        {PAID_PLANS.map((id) => {
          const p = PLANS[id];
          const current = ent.plan.id === id && ent.active && ent.state !== "trialing";
          return (
            <section key={id} className={`card plan-card${id === "growth" ? " best" : ""}${current ? " current" : ""}`}>
              {id === "growth" && <span className="ribbon">{t("bill.best")}</span>}
              <h2>{t(p.name)}</h2>
              <div className="price">{f.money(p.price * 100, billingCurrency())} <small>{t("bill.perMonth")}</small></div>
              <p className="hint">{t(p.blurb)}</p>
              <ul>
                <li>{t("bill.base")}</li>
                <li>{t("bill.convsPerMonth", { n: f.num(p.conversations) })}</li>
                <li>{t("bill.upToMembers", { count: p.members })}</li>
                {ALL.map((ft) => <li key={ft} className={p.features.includes(ft) ? "" : "no"}>{t(FEATURE_LABELS[ft])}</li>)}
              </ul>
              {current ? <p className="tag ok">{t("bill.current")}</p>
                : subscribed ? <p className="hint">{t("bill.toChange")}</p>
                : (
                  <ActionForm action={checkoutAction} submit={t("bill.subscribe", { plan: t(p.name) })} pendingLabel={t("bill.redirecting")}>
                    <input type="hidden" name="plan" value={id} />
                  </ActionForm>
                )}
            </section>
          );
        })}
      </div>
      <p className="hint">{t("bill.footer")}</p>
    </>
  );
}
