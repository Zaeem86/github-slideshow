import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PAID_PLANS, PLANS } from "@wakeelak/agent";
import { INTL, type Locale, type T } from "@wakeelak/i18n";
import { STATE_LABEL } from "@/lib/labels";
import { extendTrialAction, replyFeedbackAction, resolveFeedbackAction, setPlanAction, suspendAction } from "@/app/actions/platform";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { platformBusinesses, platformFeedbackList } from "@/lib/data/platform";
import { FEEDBACK_KIND_KEYS } from "@/lib/data/feedback";
import { formatter } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { logout } from "@/app/actions/auth";
import { ownerBusinessId } from "@/lib/data/platform-team";
import { platformCan } from "@/lib/platform";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.admin"), robots: { index: false } };
}
export const dynamic = "force-dynamic";

function ago(d: Date | null, t: T, locale: Locale) {
  if (!d) return t("adm.noMessages");
  const h = Math.floor((Date.now() - d.getTime()) / 3_600_000);
  if (h < 1) return t("adm.underHour");
  const rtf = new Intl.RelativeTimeFormat(INTL[locale], { numeric: "auto" });
  return h < 48 ? rtf.format(-h, "hour") : rtf.format(-Math.floor(h / 24), "day");
}

export default async function AdminPage() {
  const user = await requireUser();
  const access = user.platform;
  if (user.support || !access) notFound();
  const { t, locale } = await getT();
  const { longDate } = formatter(locale);
  const TZ = user.business.timezone;
  const can = { subscriptions: platformCan(access, "subscriptions"), suspend: platformCan(access, "suspend"), feedback: platformCan(access, "feedback"), support: platformCan(access, "support") };
  const [rows, feedback, ownerBusiness] = await Promise.all([platformBusinesses(), can.feedback ? platformFeedbackList() : [], ownerBusinessId()]);
  // assistants have no say over the platform owner's own business
  const mine = (id: string) => !access.owner && id === ownerBusiness;
  const active = rows.filter((r) => r.ent.active).length;
  const paying = rows.filter((r) => r.ent.state === "active" || r.ent.state === "past_due").length;
  const quiet = rows.filter((r) => r.ent.active && (!r.lastMessage || Date.now() - r.lastMessage.getTime() > 7 * 86_400_000)).length;
  const open = feedback.filter((x) => !x.f.resolvedAt).length;

  return (
    <main className="main admin">
      <div className="inline">
        <h1>{t("nav.admin")}</h1>
        {access.owner && <Link href="/admin/team">{t("pt.title")}</Link>}
        {user.business.internal ? (
          <>
            <Link href="/dashboard/account">{t("acct.nav")}</Link>
            <form action={logout}><button type="submit" className="btn ghost sm">{t("nav.logout")}</button></form>
          </>
        ) : <Link href="/dashboard">{t("adm.myDashboard")}</Link>}
      </div>
      <div className="kpis">
        <div className="kpi"><span>{t("adm.businesses")}</span><b>{rows.length}</b></div>
        <div className="kpi"><span>{t("adm.active")}</span><b>{active}</b></div>
        <div className="kpi"><span>{t("adm.paying")}</span><b>{paying}</b></div>
        <div className={`kpi${quiet ? " alert" : ""}`}><span>{t("adm.quiet")}</span><b>{quiet}</b></div>
      </div>

      <section className="card">
        <h2>{t("adm.businesses")}</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>{t("adm.business")}</th><th>{t("inv.colStatus")}</th><th>{t("adm.monthConvs")}</th><th>{t("adm.setup")}</th><th>{t("adm.lastActive")}</th><th>{t("inv.actions")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.b.id} data-business={r.b.name}>
                  <td><b>{r.b.name}</b><br /><small className="hint">{r.owner ?? "—"} · {r.b.type}</small><br />
                    {can.support && !mine(r.b.id) && <Link href={`/admin/b/${r.b.id}`}>{t("adm.diagnose")}</Link>}
                    {r.supportAllowed && <span className="tag">{t("adm.accessAllowed")}</span>}
                  </td>
                  <td>
                    {t(r.ent.plan.name)} <span className={`tag ${r.ent.active ? "ok" : "bad"}`}>{t(STATE_LABEL[r.ent.state])}</span>
                    <br /><small className="hint">{r.ent.state === "trialing" || r.ent.state === "trial_ended" ? t("adm.trialUntil", { date: longDate(r.b.trialEndsAt, TZ) }) : r.b.currentPeriodEnd ? t("adm.until", { date: longDate(r.b.currentPeriodEnd, TZ) }) : ""}</small>
                  </td>
                  <td>{r.convs} / {r.ent.plan.conversations}</td>
                  <td><div className="setup">
                    <span className={r.services ? "y" : "n"}>{t("nav.services")}</span>
                    <span className={r.knowledge ? "y" : "n"}>{t("adm.knowledge")}</span>
                    <span className={r.whatsapp ? "y" : "n"}>WhatsApp</span>
                    {r.openHandoffs > 0 && <span className="n">{t("adm.openHandoffs", { count: r.openHandoffs })}</span>}
                  </div></td>
                  <td>{ago(r.lastMessage, t, locale)}</td>
                  <td><div className="admin-actions">
                    {!mine(r.b.id) && can.subscriptions && (<>
                    <form action={extendTrialAction}><input type="hidden" name="id" value={r.b.id} /><input type="hidden" name="days" value="14" /><button className="btn ghost sm">{t("adm.extend")}</button></form>
                    <form action={setPlanAction} className="inline-form">
                      <input type="hidden" name="id" value={r.b.id} />
                      <select name="plan" aria-label={t("adm.planOf", { name: r.b.name })} defaultValue="growth">{PAID_PLANS.map((p) => <option key={p} value={p}>{t(PLANS[p].name)}</option>)}</select>
                      <button className="btn ghost sm">{t("adm.activate30")}</button>
                    </form>
                    </>)}
                    {!mine(r.b.id) && can.suspend && r.ent.active && <form action={suspendAction}><input type="hidden" name="id" value={r.b.id} /><button className="btn danger sm">{t("adm.suspend")}</button></form>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {can.feedback && <section className="card">
        <h2>{t("adm.feedback")} {open > 0 && <span className="count">{open}</span>}</h2>
        {!feedback.length && <p className="hint">{t("adm.noFeedback")}</p>}
        <ul className="feedback-list">
          {feedback.map(({ f, business, author }) => (
            <li key={f.id} className={f.resolvedAt ? "done" : ""}>
              <div><span className="tag">{t(FEEDBACK_KIND_KEYS[f.kind] ?? "fb.other")}</span> <b>{business}</b> <small className="hint">{author ?? ""} · {longDate(f.createdAt, TZ)}{f.page ? ` · ${f.page}` : ""}</small></div>
              <p dir="auto">{f.body}</p>
              {f.reply ? <blockquote className="reply"><p dir="auto">{f.reply}</p></blockquote> : (
                <ActionForm action={replyFeedbackAction} submit={t("adm.replySend")} pendingLabel={t("inbox.sending")} buttonClass="btn sm">
                  <input type="hidden" name="id" value={f.id} />
                  <textarea name="reply" rows={2} required maxLength={4000} aria-label={t("adm.replyLabel")} placeholder={t("adm.replyLabel")} />
                </ActionForm>
              )}
              {!f.resolvedAt && <form action={resolveFeedbackAction}><input type="hidden" name="id" value={f.id} /><button className="btn ghost sm">{t("adm.resolved")}</button></form>}
            </li>
          ))}
        </ul>
      </section>}
    </main>
  );
}
