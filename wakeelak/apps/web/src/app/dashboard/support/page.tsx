import { ActionForm } from "@/components/ActionForm";
import { SupportContact } from "@/components/SupportContact";
import { sendFeedbackAction } from "@/app/actions/platform";
import { grantSupportAction, revokeSupportAction } from "@/app/actions/support";
import { requireUser } from "@/lib/auth";
import { FEEDBACK_KIND_KEYS, FEEDBACK_KINDS, messagesFor } from "@/lib/data/feedback";
import { activeGrant, GRANT_HOURS, supportVisitLog } from "@/lib/data/support";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { supportContact } from "@/lib/support-contact";

export const generateMetadata = pageTitle("sup.nav");

export default async function SupportPage() {
  const user = await requireUser();
  const { t, locale } = await getT();
  const { dateTime } = formatter(locale);
  const tz = user.business.timezone;
  const manages = can(user.role, "team:manage");
  const [messages, grant, visits] = await Promise.all([
    messagesFor(user.business.id, user.id, manages),
    activeGrant(user.business.id),
    manages ? supportVisitLog(user.business.id) : Promise.resolve([]),
  ]);
  const contact = supportContact();
  return (
    <>
      <h1>{t("sup.nav")}</h1>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("sup.contact.h")}</h2>
        {contact.email || contact.whatsapp ? <SupportContact t={t} /> : <p className="mute" style={{ margin: 0 }}>{t("sup.contact.none")}</p>}
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("sup.send.h")}</h2>
        <ActionForm action={sendFeedbackAction} submit={t("fb.send")} pendingLabel={t("inbox.sending")}>
          <label>{t("fb.kind")}
            <select name="kind" defaultValue="bug">
              {FEEDBACK_KINDS.map((k) => <option key={k} value={k}>{t(FEEDBACK_KIND_KEYS[k])}</option>)}
            </select>
          </label>
          <label>{t("fb.body")}<textarea name="body" rows={4} required maxLength={2000} placeholder={t("fb.placeholder")} /></label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("sup.messages.h")}</h2>
        {!messages.length && <p className="hint">{t("sup.noMessages")}</p>}
        <ul className="feedback-list">
          {messages.map(({ f, author }) => (
            <li key={f.id}>
              <div><span className="tag">{t(FEEDBACK_KIND_KEYS[f.kind] ?? "fb.other")}</span> <small className="hint">{author ?? ""} · {dateTime(f.createdAt, tz)}</small></div>
              <p dir="auto">{f.body}</p>
              {f.reply
                ? <blockquote className="reply"><b>{t("sup.reply")}</b><p dir="auto">{f.reply}</p></blockquote>
                : <small className="hint">{t("sup.waiting")}</small>}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="access">
        <h2>{t("sup.access.h")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("sup.access.body")}</p>
        <p><b>{grant ? t("sup.access.on", { time: dateTime(grant.expiresAt, tz) }) : t("sup.access.off")}</b></p>
        {can(user.role, "support:grant") ? (
          <div className="inline">
            <form action={grantSupportAction} className="inline-form">
              <label>{t("sup.access.duration")}
                <select name="hours" defaultValue="24">
                  {GRANT_HOURS.map((h) => <option key={h} value={h}>{t(`sup.access.h${h}`)}</option>)}
                </select>
              </label>
              <button className="btn">{t("sup.access.grant")}</button>
            </form>
            {grant && <form action={revokeSupportAction}><button className="btn danger">{t("sup.access.revoke")}</button></form>}
          </div>
        ) : <p className="hint">{t("sup.access.ownerOnly")}</p>}
        {manages && (
          <>
            <h3>{t("sup.visits.h")}</h3>
            {!visits.length && <p className="hint">{t("sup.visits.none")}</p>}
            <ul>
              {visits.map((v) => <li key={v.id}><bdi dir="ltr">{v.adminEmail}</bdi> · {dateTime(v.at, tz)}</li>)}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
