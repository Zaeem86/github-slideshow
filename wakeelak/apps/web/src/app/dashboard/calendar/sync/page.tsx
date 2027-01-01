import Link from "next/link";
import { localDate, localTime } from "@wakeelak/agent";
import { PROVIDERS, providerConfigured, takesAppointments, type Provider } from "@wakeelak/channels";
import { fmtWeekday, translateMsg, type MessageKey } from "@wakeelak/i18n";
import { connectCalendarAction, disconnectCalendarAction, syncNowAction } from "@/app/actions/calendar-sync";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Denied } from "@/components/Denied";
import { requireUser } from "@/lib/auth";
import { planBlocks } from "@/lib/data/billing";
import { listCalendarConnections } from "@/lib/data/calendar";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("sync.title");

const NAME: Record<Provider, string> = { google: "Google Calendar", microsoft: "Outlook" };
const RESULT: Record<string, [MessageKey, "ok" | "err"]> = {
  connected: ["sync.connected", "ok"], refused: ["sync.refused", "err"], permission: ["sync.permission", "err"],
  taken: ["sync.taken", "err"], state: ["sync.expired", "err"], failed: ["sync.failed", "err"],
};

export default async function CalendarSyncPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "calendar:manage")) return <Denied />;
  const { t, locale } = await getT();
  const tz = user.business.timezone;
  const [all, own, blocked, { result }] = await Promise.all([
    listCalendarConnections(user.business.id), takesAppointments(user.id), planBlocks(user.business.id, "booking"), searchParams,
  ]);
  const mine = all.find((c) => c.userId === user.id);
  const others = can(user.role, "team:manage") ? all.filter((c) => c.userId !== user.id) : [];
  const providers = PROVIDERS.filter(providerConfigured);
  const note = result ? RESULT[result] : undefined;
  const when = (d: Date | null) => (d ? `${fmtWeekday(locale, localDate(d, tz))} ${localTime(d, tz)}` : t("sync.never"));

  return (
    <>
      <AutoRefresh ms={15000} />
      <p><Link href="/dashboard/calendar">{t("sync.back")}</Link></p>
      <h1>{t("sync.title")}</h1>
      {note && <p className={`msg ${note[1]}`} role="status">{t(note[0])}</p>}

      <section className="card" style={{ maxWidth: 720 }} id="mine">
        <h2>{t("sync.mine")}</h2>
        {mine ? (
          <>
            <p><span className={`st ${mine.status === "ok" ? "ok" : "warn"}`}>{t(mine.status === "ok" ? "sync.stOk" : mine.status === "error" ? "sync.stError" : "sync.stReconnect")}</span>{" "}
              <b>{NAME[mine.provider]}</b> <span dir="ltr">{mine.account}</span></p>
            <p className="small mute">{t("sync.last", { when: when(mine.lastSyncedAt) })}</p>
            {mine.notice && <p className="msg warn" role="status">{translateMsg(t, mine.notice)}</p>}
            <div className="inline">
              {mine.status === "reconnect"
                ? <ConnectButton provider={mine.provider} label={t("sync.reconnect")} />
                : <form action={syncNowAction}><button className="btn ghost sm">{t("sync.now")}</button></form>}
              <Disconnect id={mine.id} label={t("sync.disconnect")} />
            </div>
            <p className="hint">{t("sync.disconnectHint")}</p>
          </>
        ) : blocked ? (
          <p className="msg warn">{blocked}</p>
        ) : providers.length ? (
          <>
            <p className="mute" style={{ marginTop: 0 }}>{t("sync.intro")}</p>
            <div className="inline">
              {providers.map((p) => <ConnectButton key={p} provider={p} label={t("sync.connect", { name: NAME[p] })} />)}
            </div>
          </>
        ) : (
          <p className="mute">{t("sync.notConfigured")}</p>
        )}
      </section>

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("sync.how")}</h2>
        <ul style={{ lineHeight: 1.8, marginBottom: 0 }}>
          <li>{t("sync.howOut")}</li>
          <li>{t("sync.howIn")}</li>
          <li><b>{t(own ? "sync.howMine" : "sync.howAll")}</b></li>
          <li>{t("sync.howChange")}</li>
          <li>{t("sync.howPrivacy")}</li>
        </ul>
      </section>

      {others.length > 0 && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>{t("sync.team")}</h2>
          {others.map((c) => (
            <div key={c.id} className="inline" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <span><b>{c.name}</b> · {NAME[c.provider]} <span dir="ltr">{c.account}</span>{" "}
                <span className={`st ${c.status === "ok" ? "ok" : "warn"}`}>{t(c.status === "ok" ? "sync.stOk" : c.status === "error" ? "sync.stError" : "sync.stReconnect")}</span></span>
              <Disconnect id={c.id} label={t("sync.disconnect")} />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function ConnectButton({ provider, label }: { provider: Provider; label: string }) {
  return (
    <form action={connectCalendarAction}>
      <input type="hidden" name="provider" value={provider} />
      <button className="btn">{label}</button>
    </form>
  );
}

function Disconnect({ id, label }: { id: string; label: string }) {
  return (
    <form action={disconnectCalendarAction}>
      <input type="hidden" name="id" value={id} />
      <button className="btn danger sm">{label}</button>
    </form>
  );
}
