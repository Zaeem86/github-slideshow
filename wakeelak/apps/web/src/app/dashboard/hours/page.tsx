import { Denied } from "@/components/Denied";
import { HoursForm } from "@/components/HoursForm";
import { requireUser } from "@/lib/auth";
import { allStaffHours } from "@/lib/data/hours";
import { listMembers } from "@/lib/data/team";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("hours.title");

export default async function HoursPage() {
  const user = await requireUser();
  if (!can(user.role, "settings:edit")) return <Denied />;
  const { t } = await getT();
  const [hours, members] = await Promise.all([allStaffHours(user.business.id), listMembers(user.business.id)]);
  const manageTeam = can(user.role, "team:manage");
  return (
    <>
      <div>
        <h1>{t("hours.title")}</h1>
        <p className="mute">{t("hours.intro", { tz: user.business.timezone })}</p>
      </div>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>{t("hours.business")}</h2>
        <HoursForm rows={hours.filter((h) => h.staffId === null)} prefix="biz" submit={t("hours.saveBusiness")} />
      </section>
      {manageTeam && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>{t("hours.staff")}</h2>
          <p className="mute" style={{ marginTop: 0 }}>{t("hours.staffIntro")}</p>
          {members.map((m) => {
            const rows = hours.filter((h) => h.staffId === m.id);
            return (
              <details key={m.id} className="staff-hours" open={rows.length > 0}>
                <summary><b>{m.name}</b> <span className="small mute">{rows.length ? t("hours.takes") : t("hours.notTakes")}</span></summary>
                <HoursForm rows={rows} staffId={m.id} prefix={`s-${m.id.slice(0, 8)}`} submit={t("hours.saveStaff", { name: m.name })} />
              </details>
            );
          })}
        </section>
      )}
    </>
  );
}
