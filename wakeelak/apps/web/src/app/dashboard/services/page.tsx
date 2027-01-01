import Link from "next/link";
import { addService, deleteServiceAction, toggleServiceAction, updateServiceAction } from "@/app/actions/dashboard";
import { ActionForm } from "@/components/ActionForm";
import { requireUser } from "@/lib/auth";
import { listServices } from "@/lib/data/services";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.services");

export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const user = await requireUser();
  const { t, locale } = await getT();
  const { money } = formatter(locale);
  const list = await listServices(user.business.id);
  const manage = can(user.role, "services:manage");
  const { edit } = await searchParams;
  const editing = manage ? list.find((s) => s.id === edit) : undefined;
  return (
    <>
      <div>
        <h1>{t("svc.title")}</h1>
        <p className="mute">{t("svc.intro")}</p>
      </div>
      <section className="card">
        {list.length === 0 ? <p className="empty">{t("svc.empty")}</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>{t("cal.service")}</th><th>{t("svc.price")}</th><th>{t("svc.duration")}</th><th>{t("inv.colStatus")}</th>{manage && <th />}</tr></thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{money(s.priceMinor, user.business.currency)}</td>
                    <td>{t("svc.minutes", { count: s.durationMin })}</td>
                    <td><span className={`st ${s.active ? "ok" : "warn"}`}>{s.active ? t("svc.active") : t("svc.paused")}</span></td>
                    {manage && (
                      <td>
                        <div className="inline">
                          <Link className="btn ghost sm" href={`/dashboard/services?edit=${s.id}#edit`}>{t("common.edit")}</Link>
                          <form action={toggleServiceAction}><input type="hidden" name="id" value={s.id} /><button className="btn ghost sm">{s.active ? t("svc.pause") : t("svc.activate")}</button></form>
                          <form action={deleteServiceAction}><input type="hidden" name="id" value={s.id} /><button className="btn danger sm">{t("common.delete")}</button></form>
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
      {editing && (
        <section className="card" style={{ maxWidth: 640 }} id="edit">
          <h2>{t("svc.editTitle", { name: editing.name })}</h2>
          <p className="hint">{t("svc.editHint")}</p>
          <ActionForm key={editing.id} action={updateServiceAction} submit={t("common.save")} keepOnSuccess>
            <input type="hidden" name="id" value={editing.id} />
            <label>{t("f.serviceName")}<input id="edit-name" name="name" required minLength={2} maxLength={80} defaultValue={editing.name} /></label>
            <div className="grid2">
              <label>{t("svc.priceIn", { currency: user.business.currency })}<input id="edit-price" name="price" type="number" min={0} step="0.01" required inputMode="decimal" defaultValue={editing.priceMinor / 100} /></label>
              <label>{t("svc.durationMin")}<input id="edit-duration" name="durationMin" type="number" min={5} max={600} step={5} required defaultValue={editing.durationMin} /></label>
            </div>
          </ActionForm>
          <p style={{ marginBottom: 0 }}><Link href="/dashboard/services">{t("common.cancel")}</Link></p>
        </section>
      )}
      {manage && !editing && (
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>{t("svc.add")}</h2>
          <ActionForm action={addService} submit={t("svc.addSubmit")}>
            <label>{t("f.serviceName")}<input id="svc-name" name="name" required minLength={2} maxLength={80} /></label>
            <div className="grid2">
              <label>{t("svc.priceIn", { currency: user.business.currency })}<input id="svc-price" name="price" type="number" min={0} step="0.01" required inputMode="decimal" /></label>
              <label>{t("svc.durationMin")}<input id="svc-duration" name="durationMin" type="number" min={5} max={600} step={5} required defaultValue={30} /></label>
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
