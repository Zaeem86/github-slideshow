import Link from "next/link";
import { NOTIFY_EVENTS } from "@wakeelak/agent";
import { pushAvailable, vapidKeys } from "@wakeelak/channels";
import { translateMsg } from "@wakeelak/i18n";
import { saveNotificationSettingsAction } from "@/app/actions/notifications";
import { ActionForm } from "./ActionForm";
import { MarkSeen } from "./MarkSeen";
import { PushToggle } from "./PushToggle";
import type { requireUser } from "@/lib/auth";
import { listNotifications, seenAt } from "@/lib/data/notifications";
import { formatter } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { can } from "@/lib/permissions";

const SHOWN = 5;

/**
 * The assistant's notifications, inside Settings: what it said, this device, and (for those who may change
 * settings) what it tells and whom.
 */
export async function NotificationsCard({ user, choices }: {
  user: Awaited<ReturnType<typeof requireUser>>;
  choices?: { notifyEvents: string[]; notifyWho: string };
}) {
  const { t, locale } = await getT();
  const { dateTime } = formatter(locale);
  const [list, since] = await Promise.all([listNotifications(user.business.id), seenAt(user.id)]);
  const isNew = (at: Date) => !since || at > since;
  const item = (n: (typeof list)[number]) => (
    <li key={n.id} className={isNew(n.createdAt) ? "new" : ""} data-kind={n.kind}>
      {/* the mailbox page is for those who manage it; others find the conversation in the inbox */}
      <Link href={n.kind === "email" && !can(user.role, "email:manage") ? "/dashboard/inbox" : n.link}>
        <span dir="auto">{translateMsg(t, n.text)}</span>
        <small className="hint">{dateTime(n.createdAt, user.business.timezone)}</small>
      </Link>
    </li>
  );
  return (
    <section className="card" style={{ maxWidth: 720 }} id="alerts">
      <h2>{t("ntf.settings")}</h2>
      <p className="mute" style={{ marginTop: 0 }}>{t("ntf.settingsBody")}</p>

      {!user.support && <MarkSeen unread={list.some((n) => isNew(n.createdAt))} />}
      <h3>{t("ntf.recent")}</h3>
      {!list.length && <p className="hint">{t("ntf.empty")}</p>}
      <ul className="notices">{list.slice(0, SHOWN).map(item)}</ul>
      {list.length > SHOWN && (
        <details>
          <summary>{t("ntf.older", { count: list.length - SHOWN })}</summary>
          <ul className="notices">{list.slice(SHOWN).map(item)}</ul>
        </details>
      )}

      {!user.support && (
        <>
          <h3>{t("ntf.device")}</h3>
          {pushAvailable() ? <PushToggle publicKey={(await vapidKeys()).publicKey} /> : <p className="hint">{t("ntf.notSetUp")}</p>}
        </>
      )}

      {choices && (
        <ActionForm action={saveNotificationSettingsAction} submit={t("common.save")} keepOnSuccess>
          <fieldset className="perms">
            <legend>{t("ntf.what")}</legend>
            {NOTIFY_EVENTS.map((e) => (
              <label key={e} className="agree">
                <input type="checkbox" name="event" value={e} id={`ntf-${e}`} defaultChecked={choices.notifyEvents.includes(e)} />
                <span>{t(`ntf.e.${e}`)}</span>
              </label>
            ))}
          </fieldset>
          <label>{t("ntf.who")}
            <select id="ntf-who" name="who" defaultValue={choices.notifyWho}>
              <option value="managers">{t("alert.managers")}</option>
              <option value="team">{t("alert.team")}</option>
            </select>
          </label>
        </ActionForm>
      )}
    </section>
  );
}
