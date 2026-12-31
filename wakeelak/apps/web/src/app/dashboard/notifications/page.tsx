import Link from "next/link";
import { pushAvailable, vapidKeys } from "@wakeelak/channels";
import { translateMsg } from "@wakeelak/i18n";
import { MarkSeen } from "@/components/MarkSeen";
import { PushToggle } from "@/components/PushToggle";
import { requireUser } from "@/lib/auth";
import { listNotifications, seenAt } from "@/lib/data/notifications";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("ntf.nav");

export default async function NotificationsPage() {
  const user = await requireUser();
  const { t, locale } = await getT();
  const { dateTime } = formatter(locale);
  const [list, since] = await Promise.all([listNotifications(user.business.id), seenAt(user.id)]);
  const isNew = (at: Date) => !since || at > since;
  return (
    <>
      <div>
        <h1>{t("ntf.title")}</h1>
        <p className="mute">{t("ntf.intro")}</p>
      </div>
      {!user.support && <MarkSeen unread={list.some((n) => isNew(n.createdAt))} />}
      {!user.support && (
        <section className="card" style={{ maxWidth: 720 }} id="device">
          <h2>{t("ntf.device")}</h2>
          {pushAvailable() ? <PushToggle publicKey={(await vapidKeys()).publicKey} /> : <p className="hint">{t("ntf.notSetUp")}</p>}
          {can(user.role, "settings:edit") && <p className="small"><Link href="/dashboard/settings#alerts">{t("ntf.choose")}</Link></p>}
        </section>
      )}
      <section className="card" style={{ maxWidth: 720 }}>
        {!list.length && <p className="hint">{t("ntf.empty")}</p>}
        <ul className="notices">
          {list.map((n) => (
            <li key={n.id} className={isNew(n.createdAt) ? "new" : ""} data-kind={n.kind}>
              <Link href={n.link}>
                <span dir="auto">{translateMsg(t, n.text)}</span>
                <small className="hint">{dateTime(n.createdAt, user.business.timezone)}</small>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
