import Link from "next/link";
import { EMAIL_NOTIFY, getEmailAccount, gmailSignInConfigured, mailConfigured } from "@wakeelak/channels";
import {
  assistEmailAction, connectGmailAction, connectImapAction, disconnectEmailAction, saveEmailSettingsAction, trashEmailAction, trashUnwantedAction,
} from "@/app/actions/email";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { listEmails, unwantedIds, type EmailFilter } from "@/lib/data/email";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import type { MessageKey } from "@wakeelak/i18n";

export const generateMetadata = pageTitle("eml.title");

const FILTERS: EmailFilter[] = ["all", "customer", "unwanted"];
const RESULTS = ["connected", "login", "host", "failed", "state", "permission", "refused"] as const;
const TONE: Record<string, string> = { customer: "co", personal: "ok", newsletter: "warn", spam: "bad" };

export default async function EmailPage({ searchParams }: { searchParams: Promise<{ filter?: string; result?: string }> }) {
  const user = await requireUser();
  // a mailbox holds private mail: the owner and managers only, never a support visit
  if (!can(user.role, "email:manage") || user.support) return <Denied />;
  const { t, locale } = await getT();
  const { date, time } = formatter(locale);
  const tz = user.business.timezone;
  const q = await searchParams;
  const filter = FILTERS.find((f) => f === q.filter) ?? "all";
  const result = RESULTS.find((r) => r === q.result);
  const [account, blocked] = await Promise.all([getEmailAccount(user.business.id), planBlocks(user.business.id, "email")]);
  const [list, unwanted] = account ? await Promise.all([listEmails(user.business.id, filter), unwantedIds(user.business.id)]) : [[], []];

  return (
    <>
      <h1>{t("eml.title")}</h1>
      <p className="mute" style={{ margin: 0, maxWidth: 720 }}>{t("eml.intro")}</p>
      {result && <p className={`msg ${result === "connected" ? "ok" : "err"}`} role="status">{t(`eml.result.${result}`)}</p>}
      {blocked && <p className="msg warn" role="status">{blocked}</p>}

      {account && (
        <section className="card" style={{ maxWidth: 720 }} id="account">
          <div className="inline" style={{ justifyContent: "space-between" }}>
            <div>
              <b dir="ltr">{account.address}</b>
              <div className="small mute">{account.lastSyncedAt ? t("eml.lastChecked", { time: `${date(account.lastSyncedAt, tz)} ${time(account.lastSyncedAt, tz)}` }) : t("eml.notCheckedYet")}</div>
            </div>
            <span className={`st ${account.status === "ok" ? "ok" : "bad"}`}>{account.status === "ok" ? t("eml.connected") : account.status === "error" ? t("eml.error") : t("eml.reconnect")}</span>
          </div>
          <ActionForm action={saveEmailSettingsAction} submit={t("common.save")} keepOnSuccess>
            <label className="inline" style={{ fontWeight: 400, marginTop: 12 }}>
              <input type="checkbox" name="autoReply" defaultChecked={account.autoReply} style={{ width: "auto", margin: 0, minHeight: 0 }} />
              {t("eml.autoReply")}
            </label>
            <p className="hint" style={{ marginTop: 0 }}>{t("eml.autoReplyHint")}</p>
            <label>{t("eml.notify")}
              <select id="email-notify" name="notify" defaultValue={account.notify}>
                {EMAIL_NOTIFY.map((v) => <option key={v} value={v}>{t(`eml.notify.${v}`)}</option>)}
              </select>
            </label>
          </ActionForm>
          {!mailConfigured() && <p className="hint">{t("eml.noMail")}</p>}
          <form action={disconnectEmailAction} style={{ marginTop: 12 }}>
            <button className="btn danger sm">{t("eml.disconnect")}</button>
            <span className="small mute"> {t("eml.disconnectHint")}</span>
          </form>
        </section>
      )}

      {!blocked && (!account || account.status === "reconnect") && (
        <>
          {gmailSignInConfigured() && (
            <section className="card" style={{ maxWidth: 720 }} id="gmail">
              <h2>{t("eml.gmailTitle")}</h2>
              <form action={connectGmailAction}><button className="btn">{t("eml.gmailButton")}</button></form>
            </section>
          )}
          <section className="card" style={{ maxWidth: 720 }} id="imap">
            <h2>{t("eml.otherTitle")}</h2>
            <p className="mute" style={{ marginTop: 0 }}>{t("eml.otherHint")}</p>
            <ActionForm action={connectImapAction} submit={t("eml.connect")} keepOnSuccess>
              <label>{t("eml.address")}<input id="email-address" name="address" type="email" required dir="ltr" autoComplete="off" defaultValue={account?.address ?? ""} /></label>
              <label>{t("eml.password")}<input id="email-password" name="password" type="password" required dir="ltr" autoComplete="new-password" /></label>
              <details style={{ marginBottom: 12 }}>
                <summary>{t("eml.servers")}</summary>
                <p className="hint">{t("eml.serversHint")}</p>
                <label>{t("eml.imapHost")}<input id="email-imap" name="imapHost" dir="ltr" placeholder="imap.example.com" autoComplete="off" /></label>
                <label>{t("eml.smtpHost")}<input id="email-smtp" name="smtpHost" dir="ltr" placeholder="smtp.example.com" autoComplete="off" /></label>
                <label>{t("eml.smtpPort")}
                  <select id="email-port" name="smtpPort" defaultValue="" dir="ltr">
                    <option value="">—</option><option value="465">465</option><option value="587">587</option>
                  </select>
                </label>
              </details>
            </ActionForm>
          </section>
        </>
      )}

      {account && (
        <>
          <AutoRefresh ms={15_000} />
          <div className="inline" style={{ justifyContent: "space-between" }}>
            <nav className="tabs" aria-label={t("eml.list")}>
              {FILTERS.map((f) => <Link key={f} href={f === "all" ? "/dashboard/email" : `/dashboard/email?filter=${f}`} aria-current={filter === f ? "page" : undefined}>{t(`eml.filter.${f}`)}</Link>)}
            </nav>
            {unwanted.length > 0 && <ActionForm action={trashUnwantedAction} submit={t("eml.trashAll", { count: unwanted.length })} buttonClass="btn danger sm">{null}</ActionForm>}
          </div>
          <p className="hint" style={{ margin: 0 }}>{t("eml.trashNote")}</p>
          <section className="card" id="mail">
            {list.length === 0 && <p className="empty">{t("eml.empty")}</p>}
            {list.map((m) => (
              <article className="mail" key={m.id}>
                <div className="inline" style={{ justifyContent: "space-between" }}>
                  <b><bdi>{m.fromName ?? m.fromAddress}</bdi> {m.fromName && <span className="small mute" dir="ltr">{m.fromAddress}</span>}</b>
                  <span className="small mute">{date(m.receivedAt, tz)} {time(m.receivedAt, tz)}</span>
                </div>
                <div dir="auto">{m.subject || t("eml.noSubject")}</div>
                <p className="small mute" dir="auto" style={{ margin: 0 }}>{m.summary ?? m.preview}</p>
                <div className="inline" style={{ marginTop: 6 }}>
                  <span className={`st ${TONE[m.category] ?? ""}`}>{t(`eml.cat.${m.category}` as MessageKey)}</span>
                  {m.trashedAt ? <span className="small mute">{t("eml.trashed")}</span> : (
                    <>
                      {m.conversationId
                        ? <Link className="btn ghost sm" href={`/dashboard/inbox/${m.conversationId}`}>{t("eml.open")}</Link>
                        : m.category !== "spam" && !m.automated && !blocked && (
                          <form action={assistEmailAction}><input type="hidden" name="id" value={m.id} /><button className="btn ghost sm">{t("eml.assist")}</button></form>
                        )}
                      <ActionForm action={trashEmailAction} submit={t("eml.trash")} buttonClass="btn danger sm"><input type="hidden" name="id" value={m.id} /></ActionForm>
                    </>
                  )}
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </>
  );
}
