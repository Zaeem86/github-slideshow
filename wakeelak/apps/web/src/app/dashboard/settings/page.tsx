import { headers } from "next/headers";
import { saveSettings } from "@/app/actions/dashboard";
import { connectWhatsAppAction, disconnectWhatsAppAction, rotateCalendarAction, toggleRemindersAction } from "@/app/actions/channels";
import { calendarToken, whatsappChannel } from "@/lib/data/channels";
import { saveInvoiceSettingsAction } from "@/app/actions/invoices";
import { BRIEF_HOURS, mailConfigured, templateBodies, HANDOFF_ALERTS } from "@wakeelak/channels";
import { saveApprovalAction, saveBriefSettingsAction, saveReviewSettingsAction, sendBriefNowAction, saveAlertSettingsAction, saveAssistantAction } from "@/app/actions/growth";
import { ASSISTANT_NAME_MAX, BACKDROPS, DEFAULT_ASSISTANT_NAME, PALETTE_SWATCH, PALETTES, paletteOf } from "@/lib/backdrop";
import { LOCALES, LOCALE_NAMES, toLocale } from "@wakeelak/i18n";
import { CopyButton } from "@/components/CopyButton";
import { ActionForm } from "@/components/ActionForm";
import { deleteAccountAction } from "@/app/actions/account";
import { saveNotificationSettingsAction } from "@/app/actions/notifications";
import { PushToggle } from "@/components/PushToggle";
import { NOTIFY_EVENTS } from "@wakeelak/agent";
import { pushAvailable, vapidKeys } from "@wakeelak/channels";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/data/business";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { CURRENCIES, TIMEZONES } from "@/lib/validation";

export const generateMetadata = pageTitle("nav.settings");

export default async function SettingsPage() {
  const user = await requireUser();
  if (!can(user.role, "settings:edit")) return <Denied />;
  const b = await getBusiness(user.business.id);
  if (!b) return <Denied />;
  const { t } = await getT();
  const customerLocale = toLocale(b.locale);
  const h = await headers();
  const origin = process.env.APP_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const snippet = `<script src="${origin}/widget.js" data-business="${b.id}" async></script>`;
  const [wa, calToken] = await Promise.all([whatsappChannel(b.id), calendarToken(b.id)]);
  const icsUrl = `${origin}/api/calendar/${calToken}.ics`;
  const webhookUrl = `${origin}/api/webhooks/whatsapp`;
  return (
    <>
      <h1>{t("set.title")}</h1>
      <section className="card" style={{ maxWidth: 720 }} id="assistant">
        <h2>{t("asst.title")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("asst.body")}</p>
        <ActionForm action={saveAssistantAction} submit={t("common.save")} keepOnSuccess>
          <label>{t("asst.name")}<span className="hint">{t("asst.nameHint")}</span>
            <input id="assistant-name" name="name" defaultValue={b.assistantName ?? ""} maxLength={ASSISTANT_NAME_MAX} dir="auto" autoComplete="off" placeholder={DEFAULT_ASSISTANT_NAME} />
          </label>
          <fieldset className="palettes">
            <legend>{t("pal.title")}</legend>
            <p className="hint">{t("pal.hint")}</p>
            <div>
              {PALETTES.map((v) => (
                <label key={v}>
                  <input type="radio" name="palette" value={v} defaultChecked={paletteOf(b.palette) === v} />
                  <i aria-hidden="true">{PALETTE_SWATCH[v].map((c) => <b key={c} style={{ background: c }} />)}</i>
                  {t(`pal.${v}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label>{t("asst.look")}<span className="hint">{t("asst.lookHint")}</span>
            <select id="assistant-backdrop" name="backdrop" defaultValue={b.backdrop}>
              {BACKDROPS.map((v) => <option key={v} value={v}>{t(`asst.${v}`)}</option>)}
            </select>
          </label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <ActionForm action={saveSettings} submit={t("set.save")} keepOnSuccess>
          <div className="grid2">
            <label>{t("f.businessName")}<input id="s-name" name="name" defaultValue={b.name} required minLength={2} maxLength={80} /></label>
            <label>{t("f.businessType")}<input id="s-type" name="type" defaultValue={b.type} required minLength={2} maxLength={80} /></label>
            <label>{t("set.phone")}<input id="s-phone" name="phone" defaultValue={b.phone ?? ""} dir="ltr" inputMode="tel" placeholder="+358 9…" /></label>
            <label>{t("set.currency")}
              <select id="s-currency" name="currency" defaultValue={b.currency} dir="ltr">
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>{t("set.timezone")}
              <select id="s-timezone" name="timezone" defaultValue={b.timezone} dir="ltr">
                {TIMEZONES.map((tz) => <option key={tz}>{tz}</option>)}
              </select>
            </label>
            <label>{t("auth.customerLanguage")}
              <select id="s-locale" name="locale" defaultValue={customerLocale}>
                {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
              </select>
            </label>
            <label>{t("set.tone")}
              <select id="s-tone" name="tone" defaultValue={b.tone}>
                <option value="friendly">{t("set.friendly")}</option>
                <option value="formal">{t("set.formal")}</option>
              </select>
            </label>
          </div>
          <p className="hint" style={{ margin: 0 }}>{t("auth.customerLanguageHint")}</p>
          <label>{t("set.instructions")}<span className="hint">{t("set.instructionsHint")}</span>
            <textarea id="s-instructions" name="agentInstructions" defaultValue={b.agentInstructions ?? ""} maxLength={2000} />
          </label>
        </ActionForm>
      </section>
      <section className="card" style={{ maxWidth: 720 }} id="approval">
        <h2>{t("appr.settingTitle")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("appr.settingBody")}</p>
        <ActionForm action={saveApprovalAction} submit={t("common.save")} keepOnSuccess>
          <label className="inline" style={{ fontWeight: 400 }}>
            <input type="checkbox" name="enabled" defaultChecked={b.approvalMode} style={{ width: "auto", margin: 0, minHeight: 0 }} />
            {t("appr.enabled")}
          </label>
        </ActionForm>
        {!mailConfigured() && <p className="hint">{t("appr.noMail")}</p>}
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("set.widget")}</h2>
        <p className="mute">{t("set.widgetBody", { tag: "</body>" })}</p>
        <pre className="snippet" id="widget-snippet" dir="ltr">{snippet}</pre>
        <div className="inline">
          <CopyButton text={snippet} />
          <a className="btn ghost" href={`/w/${b.id}`} target="_blank" rel="noreferrer">{t("set.widgetTry")}</a>
        </div>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="whatsapp">
        <h2>{t("set.whatsapp")}</h2>
        {wa?.active ? (
          <>
            <p><span className="st ok">{t("set.connected")}</span> <b dir="ltr">{wa.displayName ?? wa.externalId}</b></p>
            <p className="mute">{t("set.waConnectedBody")}</p>
            <form action={disconnectWhatsAppAction}><button className="btn danger sm">{t("set.waDisconnect")}</button></form>
          </>
        ) : (
          <>
            <p className="mute" style={{ marginTop: 0 }}>{t("set.waIntro")}</p>
            <ActionForm action={connectWhatsAppAction} submit={t("set.waConnect")}>
              <div className="grid2">
                <label>Phone number ID<input id="wa-id" name="phoneNumberId" required dir="ltr" inputMode="numeric" autoComplete="off" /></label>
                <label>{t("set.waLang")}<input id="wa-lang" name="templateLanguage" defaultValue={customerLocale} dir="ltr" required /></label>
              </div>
              <label>{t("set.waToken")}<input id="wa-token" name="token" type="password" required dir="ltr" autoComplete="off" /></label>
            </ActionForm>
          </>
        )}
        <details style={{ marginTop: 12 }}>
          <summary>{t("set.waSetup")}</summary>
          <ol className="small" style={{ lineHeight: 1.9 }}>
            <li>Callback URL: <code dir="ltr">{webhookUrl}</code> · {t("set.waStep1")} <code dir="ltr">WHATSAPP_VERIFY_TOKEN</code> · <code dir="ltr">messages</code></li>
            <li>{t("set.waStep2", { language: LOCALE_NAMES[customerLocale] })}
              {Object.entries(templateBodies(customerLocale)).map(([name, body]) => <span key={name}><br /><code dir="ltr">{name}</code>: “<bdi>{body}</bdi>”</span>)}</li>
            <li>{t("set.waStep3")}</li>
          </ol>
        </details>
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("set.reminders")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("set.remindersBody")}</p>
        <form action={toggleRemindersAction} className="inline">
          <input type="hidden" name="enabled" value={b.remindersEnabled ? "0" : "1"} />
          <span className={`st ${b.remindersEnabled ? "ok" : "warn"}`}>{b.remindersEnabled ? t("set.on") : t("set.off")}</span>
          <button className="btn ghost sm">{b.remindersEnabled ? t("set.remindersOff") : t("set.remindersOn")}</button>
        </form>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="reviews">
        <h2>{t("rev.title")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("rev.body")}</p>
        <ActionForm action={saveReviewSettingsAction} submit={t("common.save")} keepOnSuccess>
          <label>{t("rev.url")}<span className="hint">{t("rev.urlHint")}</span>
            <input id="review-url" name="reviewUrl" type="url" dir="ltr" defaultValue={b.reviewUrl ?? ""} maxLength={500} placeholder="https://g.page/r/…/review" />
          </label>
          <label className="inline" style={{ fontWeight: 400 }}>
            <input type="checkbox" name="enabled" defaultChecked={b.reviewRequestsEnabled} style={{ width: "auto", margin: 0, minHeight: 0 }} />
            {t("rev.enabled")}
          </label>
        </ActionForm>
        <p className="hint">{t("rev.needsWa")}</p>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="alerts">
        <h2>{t("ntf.settings")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("ntf.settingsBody")}</p>
        <ActionForm action={saveNotificationSettingsAction} submit={t("common.save")} keepOnSuccess>
          <fieldset className="perms">
            <legend>{t("ntf.what")}</legend>
            {NOTIFY_EVENTS.map((e) => (
              <label key={e} className="agree">
                <input type="checkbox" name="event" value={e} id={`ntf-${e}`} defaultChecked={b.notifyEvents.includes(e)} />
                <span>{t(`ntf.e.${e}`)}</span>
              </label>
            ))}
          </fieldset>
          <label>{t("ntf.who")}
            <select id="ntf-who" name="who" defaultValue={b.notifyWho}>
              <option value="managers">{t("alert.managers")}</option>
              <option value="team">{t("alert.team")}</option>
            </select>
          </label>
        </ActionForm>
        <h3 style={{ marginTop: 20 }}>{t("ntf.device")}</h3>
        {pushAvailable() ? <PushToggle publicKey={(await vapidKeys()).publicKey} /> : <p className="hint">{t("ntf.notSetUp")}</p>}
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="alert-mail">
        <h2>{t("alert.title")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("alert.body")}</p>
        {!mailConfigured() && <p className="hint">{t("alert.noMail")}</p>}
        <ActionForm action={saveAlertSettingsAction} submit={t("common.save")} keepOnSuccess>
          <label>{t("alert.who")}
            <select id="alert-who" name="who" defaultValue={b.handoffAlerts}>
              {HANDOFF_ALERTS.map((v) => <option key={v} value={v}>{t(`alert.${v}`)}</option>)}
            </select>
          </label>
        </ActionForm>
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="brief">
        <h2>{t("brief.title")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("brief.body")}</p>
        {!mailConfigured() && <p className="hint">{t("brief.noMail")}</p>}
        <ActionForm action={saveBriefSettingsAction} submit={t("common.save")} keepOnSuccess>
          <label className="inline" style={{ fontWeight: 400 }}>
            <input type="checkbox" name="enabled" defaultChecked={b.dailyBriefEnabled} style={{ width: "auto", margin: 0, minHeight: 0 }} />
            {t("brief.enabled")}
          </label>
          <label>{t("brief.hour")}
            <select id="brief-hour" name="hour" defaultValue={b.dailyBriefHour} dir="ltr">
              {BRIEF_HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
            </select>
          </label>
        </ActionForm>
        {mailConfigured() && <ActionForm action={sendBriefNowAction} submit={t("brief.sendNow")} pendingLabel={t("brief.sendNow")} buttonClass="btn ghost" keepOnSuccess>{null}</ActionForm>}
      </section>

      <section className="card" style={{ maxWidth: 720 }} id="invoices">
        <h2>{t("set.invoices")}</h2>
        <ActionForm action={saveInvoiceSettingsAction} submit={t("common.save")} keepOnSuccess>
          <label>{t("set.payInstructions")}<span className="hint">{t("set.payInstructionsHint")}</span>
            <textarea id="pay-instructions" name="paymentInstructions" defaultValue={b.paymentInstructions ?? ""} maxLength={1000} placeholder={t("set.payInstructionsPh")} />
          </label>
          <label className="inline" style={{ fontWeight: 400 }}>
            <input type="checkbox" name="invoiceReminders" defaultChecked={b.invoiceRemindersEnabled} style={{ width: "auto", margin: 0, minHeight: 0 }} />
            {t("set.invoiceReminders")}
          </label>
        </ActionForm>
      </section>

      {!user.support && (
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("set.ics")}</h2>
        <p className="mute" style={{ marginTop: 0 }}>{t("set.icsBody")}</p>
        <pre className="snippet" id="ics-url" dir="ltr">{icsUrl}</pre>
        <div className="inline">
          <CopyButton text={icsUrl} />
          <form action={rotateCalendarAction}><button className="btn ghost">{t("set.icsRotate")}</button></form>
        </div>
        <p className="hint">{t("set.icsHint")}</p>
      </section>
      )}

      {can(user.role, "account:delete") && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>{t("set.data")}</h2>
          <p className="mute" style={{ marginTop: 0 }}>{t("set.dataBody")}</p>
          <a className="btn ghost" href="/api/account/export" download>{t("set.export")}</a>
          <details className="danger-zone">
            <summary>{t("set.delete")}</summary>
            <p className="hint">{t("set.deleteBody")}</p>
            {user.platform?.owner ? <p className="hint">{t("pt.ownerCantDelete")}</p> : (<ActionForm action={deleteAccountAction} submit={t("set.deleteSubmit")} pendingLabel={t("set.deleting")} danger>
              <label htmlFor="del-confirm">{t("set.deleteConfirm")} <b>{user.business.name}</b></label>
              <input id="del-confirm" name="confirm" autoComplete="off" required />
            </ActionForm>)}
          </details>
        </section>
      )}
    </>
  );
}
