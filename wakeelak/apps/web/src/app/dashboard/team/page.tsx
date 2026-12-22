import { addMemberAction, changeRoleAction, removeMemberAction } from "@/app/actions/dashboard";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { listMembers } from "@/lib/data/team";
import { assignableRoles, can, canManageMember, ROLE_LABELS } from "@/lib/permissions";

export const metadata = { title: "الفريق — وكيلك" };

export default async function TeamPage() {
  const user = await requireUser();
  const members = await listMembers(user.business.id);
  const roles = assignableRoles(user.role);
  const manage = can(user.role, "team:manage");
  return (
    <>
      <div>
        <h1>الفريق والصلاحيات</h1>
        <p className="mute">المالك يملك كل شيء. المدير يعدّل الإعدادات والخدمات ويدير الموظفين. الموظف يرى اللوحة والمحادثات فقط.</p>
      </div>
      <section className="card">
        <div className="scroll">
          <table>
            <thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th>{manage && <th />}</tr></thead>
            <tbody>
              {members.map((m) => {
                const editable = manage && canManageMember(user, m);
                return (
                  <tr key={m.id}>
                    <td><b>{m.name}</b>{m.id === user.id && <span className="small mute"> (أنت)</span>}</td>
                    <td dir="ltr" style={{ textAlign: "right" }}>{m.email}</td>
                    <td>
                      {editable && roles.length > 1 ? (
                        <form action={changeRoleAction} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <select name="role" defaultValue={m.role} aria-label={`دور ${m.name}`}>
                            {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                          </select>
                          <button className="btn ghost sm">حفظ</button>
                        </form>
                      ) : ROLE_LABELS[m.role]}
                    </td>
                    {manage && (
                      <td>
                        {editable && (
                          <form action={removeMemberAction}><input type="hidden" name="id" value={m.id} /><button className="btn danger sm">إزالة</button></form>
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
          <h2>إضافة عضو</h2>
          <ActionForm action={addMemberAction} submit="إضافة العضو">
            <div className="grid2">
              <label>الاسم<input id="m-name" name="name" required minLength={2} maxLength={80} /></label>
              <label>الدور
                <select id="m-role" name="role" defaultValue="staff">
                  {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </label>
            </div>
            <label>البريد الإلكتروني<input id="m-email" name="email" type="email" required dir="ltr" /></label>
            <label>كلمة مرور مؤقتة<span className="hint">شاركها مع العضو ليدخل بها. (الدعوة بالبريد تأتي لاحقاً)</span><input id="m-password" name="password" type="text" required minLength={8} dir="ltr" autoComplete="off" /></label>
          </ActionForm>
        </section>
      )}
    </>
  );
}
