import { addService, deleteServiceAction, toggleServiceAction } from "@/app/actions/dashboard";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { listServices } from "@/lib/data/services";
import { money } from "@/lib/format";
import { can } from "@/lib/permissions";

export const metadata = { title: "الخدمات — وكيلك" };

export default async function ServicesPage() {
  const user = await requireUser();
  const list = await listServices(user.business.id);
  const manage = can(user.role, "services:manage");
  return (
    <>
      <div>
        <h1>الخدمات والأسعار</h1>
        <p className="mute">هذه القائمة هي ما سيعرضه الوكيل على العملاء ويحجز على أساسه، فاكتب الأسعار والمدد بدقة.</p>
      </div>
      <section className="card">
        {list.length === 0 ? <p className="empty">لا خدمات بعد. أضف أول خدمة بالأسفل.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>الخدمة</th><th>السعر</th><th>المدة</th><th>الحالة</th>{manage && <th />}</tr></thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{money(s.priceMinor, user.business.currency)}</td>
                    <td>{s.durationMin} دقيقة</td>
                    <td><span className={`st ${s.active ? "ok" : "warn"}`}>{s.active ? "متاحة" : "موقوفة"}</span></td>
                    {manage && (
                      <td>
                        <div className="inline">
                          <form action={toggleServiceAction}><input type="hidden" name="id" value={s.id} /><button className="btn ghost sm">{s.active ? "إيقاف" : "تفعيل"}</button></form>
                          <form action={deleteServiceAction}><input type="hidden" name="id" value={s.id} /><button className="btn danger sm">حذف</button></form>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {manage && (
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>إضافة خدمة</h2>
          <ActionForm action={addService} submit="إضافة الخدمة">
            <label>اسم الخدمة<input id="svc-name" name="name" required minLength={2} maxLength={80} /></label>
            <div className="grid2">
              <label>السعر ({user.business.currency})<input id="svc-price" name="price" type="number" min={0} step="0.01" required inputMode="decimal" /></label>
              <label>المدة بالدقائق<input id="svc-duration" name="durationMin" type="number" min={5} max={600} step={5} required defaultValue={30} /></label>
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
