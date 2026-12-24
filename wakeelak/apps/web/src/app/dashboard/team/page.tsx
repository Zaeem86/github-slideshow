import { addMemberAction, changeRoleAction, removeMemberAction } from "@/app/actions/dashboard";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { listMembers } from "@/lib/data/team";
import { getT, pageTitle } from "@/lib/i18n";
import { assignableRoles, can, canManageMember, ROLE_KEYS } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.team");

export default async function TeamPage() {
  const user = await requireUser();
  const { t } = await getT();
  const members = await listMembers(user.business.id);
  const roles = assignableRoles(user.role);
  const manage = can(user.role, "team:manage");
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
      {manage && (
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>{t("team.add")}</h2>
          <ActionForm action={addMemberAction} submit={t("team.addSubmit")}>
            <div className="grid2">
              <label>{t("f.name")}<input id="m-name" name="name" required minLength={2} maxLength={80} /></label>
              <label>{t("team.role")}
                <select id="m-role" name="role" defaultValue="staff">
                  {roles.map((r) => <option key={r} value={r}>{t(ROLE_KEYS[r])}</option>)}
                </select>
              </label>
            </div>
            <label>{t("auth.email")}<input id="m-email" name="email" type="email" required dir="ltr" /></label>
            <label>{t("team.tempPassword")}<span className="hint">{t("team.tempPasswordHint")}</span><input id="m-password" name="password" type="text" required minLength={8} dir="ltr" autoComplete="off" /></label>
          </ActionForm>
        </section>
      )}
    </>
  );
}
