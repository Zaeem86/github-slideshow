import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LOCALES, LOCALE_NAMES } from "@wakeelak/i18n";
import { cancelPlatformInviteAction, invitePlatformAssistantAction, removeAssistantAction, saveAssistantAction } from "@/app/actions/platform-team";
import { ActionForm } from "@/components/ActionForm";
import { PERMISSION_KEYS, PermissionBoxes } from "@/components/PermissionBoxes";
import { requireUser } from "@/lib/auth";
import { listPlatformInvites, listStaff, PLATFORM_INVITE_DAYS } from "@/lib/data/platform-team";
import { formatter } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { knownPermissions } from "@/lib/platform";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("pt.title"), robots: { index: false } };
}
export const dynamic = "force-dynamic";

export default async function PlatformTeamPage() {
  const user = await requireUser();
  if (user.support || !user.platform?.owner) notFound();
  const { t, locale } = await getT();
  const { date } = formatter(locale);
  const [staff, invites] = await Promise.all([listStaff(), listPlatformInvites()]);
  const now = new Date();
  return (
    <main className="main admin">
      <p><Link href="/admin">{t("diag.back")}</Link></p>
      <h1>{t("pt.title")}</h1>
      <p className="mute">{t("pt.intro")}</p>

      {staff.map((s) => (
        <section className="card" key={s.id} style={{ maxWidth: 640 }} data-staff={s.email}>
          <h2>{s.name} <span className="tag">{t(s.owner ? "pt.owner" : "pt.assistant")}</span></h2>
          <p className="mute" dir="ltr">{s.email}</p>
          {s.owner ? <p className="hint">{t("pt.ownerHint")}</p> : (
            <>
              <ActionForm action={saveAssistantAction} submit={t("common.save")} keepOnSuccess>
                <input type="hidden" name="id" value={s.id} />
                <PermissionBoxes t={t} on={s.permissions} group={s.id} />
              </ActionForm>
              <form action={removeAssistantAction} style={{ marginTop: 10 }}><input type="hidden" name="id" value={s.id} /><button className="btn danger sm">{t("team.remove")}</button></form>
            </>
          )}
        </section>
      ))}

      {invites.length > 0 && (
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>{t("team.pending")}</h2>
          <ul className="invites">
            {invites.map((i) => (
              <li key={i.id}>
                <div><b>{i.name}</b> <span dir="ltr">{i.email}</span><br />
                  <small className="hint">{knownPermissions(i.permissions).map((p) => t(PERMISSION_KEYS[p])).join(" · ") || t("pt.viewOnly")}</small><br />
                  <small className="hint">{i.expiresAt > now ? t("team.validUntil", { date: date(i.expiresAt, user.business.timezone) }) : t("team.expired")}</small>
                </div>
                <form action={cancelPlatformInviteAction}><input type="hidden" name="id" value={i.id} /><button className="btn ghost sm">{t("team.cancelInvite")}</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" style={{ maxWidth: 640 }} id="invite">
        <h2>{t("pt.invite")}</h2>
        <p className="small mute">{t("team.inviteHint", { days: PLATFORM_INVITE_DAYS })}</p>
        <ActionForm action={invitePlatformAssistantAction} submit={t("team.inviteSubmit")} pendingLabel={t("pw.sending")}>
          <label>{t("f.name")}<input id="pt-name" name="name" required minLength={2} maxLength={80} /></label>
          <label>{t("auth.email")}<input id="pt-email" name="email" type="email" required dir="ltr" autoComplete="off" /></label>
          <label>{t("team.inviteLang")}
            <select id="pt-locale" name="locale" defaultValue={locale}>
              {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
            </select>
          </label>
          <PermissionBoxes t={t} on={[]} group="new" />
        </ActionForm>
      </section>
    </main>
  );
}
