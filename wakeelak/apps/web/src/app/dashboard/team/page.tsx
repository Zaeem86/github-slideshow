import { LOCALES, LOCALE_NAMES } from "@wakeelak/i18n";
import { cancelInviteAction, changeRoleAction, inviteMemberAction, removeMemberAction, resendInviteAction } from "@/app/actions/dashboard";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { INVITE_DAYS, listOpenInvitations } from "@/lib/data/invites";
import { listMembers } from "@/lib/data/team";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { assignableRoles, can, canManageMember, ROLE_KEYS } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.team");

export default async function TeamPage() {
  const user = await requireUser();
  const { t, locale } = await getT();
  const { date } = formatter(locale);
  const manage = can(user.role, "team:manage");
  const [members, invites] = await Promise.all([listMembers(user.business.id), manage ? listOpenInvitations(user.business.id) : []]);
  const now = new Date();
  const roles = assignableRoles(user.role);
  return (
    <>
      <div>
        <h1>{t("team.title")}</h1>
        <p className="mute">{t("team.intro")}</p>
      </div>
      <section className="card">
        <div className="scroll">
          <table>
            <thead><tr><th>{t("f.name")}</th><th>{t("auth.email")}</th><th>{t("team.role")}</th>{manage && <th />}</tr></thead>
            <tbody>
              {members.map((m) => {
                const editable = manage && canManageMember(user, m);
                return (
                  <tr key={m.id}>
                    <td><b>{m.name}</b>{m.id === user.id && <span className="small mute"> {t("team.you")}</span>}</td>
                    <td><span dir="ltr">{m.email}</span></td>
                    <td>
                      {editable && roles.length > 1 ? (
                        <form action={changeRoleAction} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <select name="role" defaultValue={m.role} aria-label={t("team.roleOf", { name: m.name })}>
                            {roles.map((r) => <option key={r} value={r}>{t(ROLE_KEYS[r])}</option>)}
                          </select>
                          <button className="btn ghost sm">{t("common.save")}</button>
                        </form>
                      ) : t(ROLE_KEYS[m.role])}
                    </td>
                    {manage && (
                      <td>
                        {editable && (
                          <form action={removeMemberAction}><input type="hidden" name="id" value={m.id} /><button className="btn danger sm">{t("team.remove")}</button></form>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {manage && invites.length > 0 && (
        <section className="card">
          <h2>{t("team.pending")}</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>{t("f.name")}</th><th>{t("auth.email")}</th><th>{t("team.role")}</th><th /><th /></tr></thead>
              <tbody>
                {invites.map((i) => (
                  <tr key={i.id}>
                    <td><b>{i.name}</b></td>
                    <td><span dir="ltr">{i.email}</span></td>
                    <td>{t(ROLE_KEYS[i.role])}</td>
                    <td className="small">{i.expiresAt > now
                      ? <span className="mute">{t("team.validUntil", { date: date(i.expiresAt, user.business.timezone) })}</span>
                      : <span className="st warn">{t("team.expired")}</span>}</td>
                    <td>
                      <div className="inline">
                        <ActionForm action={resendInviteAction} submit={t("team.resend")} pendingLabel={t("pw.sending")} className="inline-form" buttonClass="btn ghost sm">
                          <input type="hidden" name="id" value={i.id} />
                        </ActionForm>
                        <form action={cancelInviteAction}><input type="hidden" name="id" value={i.id} /><button className="btn ghost sm">{t("team.cancelInvite")}</button></form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {manage && (
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>{t("team.invite")}</h2>
          <p className="small mute">{t("team.inviteHint", { days: INVITE_DAYS })}</p>
          <ActionForm action={inviteMemberAction} submit={t("team.inviteSubmit")} pendingLabel={t("pw.sending")}>
            <div className="grid2">
              <label>{t("f.name")}<input id="m-name" name="name" required minLength={2} maxLength={80} /></label>
              <label>{t("team.role")}
                <select id="m-role" name="role" defaultValue="staff">
                  {roles.map((r) => <option key={r} value={r}>{t(ROLE_KEYS[r])}</option>)}
                </select>
              </label>
            </div>
            <div className="grid2">
              <label>{t("auth.email")}<input id="m-email" name="email" type="email" required dir="ltr" autoComplete="off" /></label>
              <label>{t("team.inviteLang")}
                <select id="m-locale" name="locale" defaultValue={locale}>
                  {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
                </select>
              </label>
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
