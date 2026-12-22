import { Denied } from "@/components/Denied";
import { HoursForm } from "@/components/HoursForm";
import { requireUser } from "@/lib/auth";
import { allStaffHours } from "@/lib/data/hours";
import { listMembers } from "@/lib/data/team";
import { can } from "@/lib/permissions";

export const metadata = { title: "ساعات العمل — وكيلك" };

export default async function HoursPage() {
  const user = await requireUser();
  if (!can(user.role, "settings:edit")) return <Denied />;
  const [hours, members] = await Promise.all([allStaffHours(user.business.id), listMembers(user.business.id)]);
  const manageTeam = can(user.role, "team:manage");
  return (
    <>
      <div>
        <h1>ساعات العمل</h1>
        <p className="mute">الوكيل لا يحجز إلا داخل هذه الساعات، وبعد ساعة على الأقل من وقت الطلب. التوقيت: {user.business.timezone}.</p>
      </div>
      <section className="card" style={{ maxWidth: 720 }}>
        <h2>ساعات المحل</h2>
        <HoursForm rows={hours.filter((h) => h.staffId === null)} prefix="biz" submit="حفظ ساعات المحل" />
      </section>
      {manageTeam && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>ساعات الموظفين</h2>
          <p className="mute" style={{ marginTop: 0 }}>
            اختياري. إن حددت ساعات لموظف فهو يستقبل مواعيد، ويُسند كل موعد لموظف متاح فيمكن حجز أكثر من عميل في نفس الوقت.
            إن لم تحدد لأحد، فالمحل يستقبل عميلاً واحداً في كل وقت.
          </p>
          {members.map((m) => {
            const rows = hours.filter((h) => h.staffId === m.id);
            return (
              <details key={m.id} className="staff-hours" open={rows.length > 0}>
                <summary><b>{m.name}</b> <span className="small mute">{rows.length ? "يستقبل مواعيد" : "لا يستقبل مواعيد"}</span></summary>
                <HoursForm rows={rows} staffId={m.id} prefix={`s-${m.id.slice(0, 8)}`} submit={`حفظ ساعات ${m.name}`} />
              </details>
            );
          })}
        </section>
      )}
    </>
  );
}
