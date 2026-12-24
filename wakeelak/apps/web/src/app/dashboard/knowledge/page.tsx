import { listKnowledge } from "@wakeelak/agent";
import { addEntryAction, deleteEntryAction, pasteAction } from "@/app/actions/knowledge";
import { ActionForm } from "@/components/ActionForm";
import { TryAgent } from "@/components/TryAgent";
import { requireUser } from "@/lib/auth";
import { getT, pageTitle } from "@/lib/i18n";
import { can } from "@/lib/permissions";

export const generateMetadata = pageTitle("nav.knowledge");

export default async function KnowledgePage() {
  const user = await requireUser();
  const { t } = await getT();
  const entries = await listKnowledge(user.business.id);
  const manage = can(user.role, "knowledge:manage");
  return (
    <>
      <div>
        <h1>{t("nav.knowledge")}</h1>
        <p className="mute">{t("kb.intro")}</p>
      </div>

      <section className="card">
        <h2>{t("kb.try")}</h2>
        <TryAgent />
      </section>

      {manage && (
        <div className="cols" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))" }}>
          <section className="card">
            <h2>{t("kb.add")}</h2>
            <ActionForm action={addEntryAction} submit={t("common.add")}>
              <label>{t("kb.titleLabel")}<input id="k-title" name="title" maxLength={200} placeholder={t("kb.titlePh")} /></label>
              <label>{t("kb.text")}<textarea id="k-text" name="text" required maxLength={3000} placeholder={t("kb.textPh")} /></label>
            </ActionForm>
          </section>
          <section className="card">
            <h2>{t("kb.paste")}</h2>
            <ActionForm action={pasteAction} submit={t("kb.pasteSubmit")}>
              <label>{t("kb.pasteLabel")}<span className="hint">{t("kb.pasteHint")}</span>
                <textarea id="k-bulk" name="bulk" required style={{ minHeight: 150 }} />
              </label>
            </ActionForm>
          </section>
        </div>
      )}

      <section className="card">
        <h2>{t("kb.saved", { count: entries.length })}</h2>
        {entries.length === 0 && <p className="empty">{t("kb.empty")}</p>}
        {entries.map((e) => (
          <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
            <div>{e.title && <b>{e.title}</b>}<small style={{ whiteSpace: "pre-wrap", color: "var(--ink)" }}>{e.text}</small></div>
            {manage && <form action={deleteEntryAction}><input type="hidden" name="id" value={e.id} /><button className="btn danger sm">{t("common.delete")}</button></form>}
          </div>
        ))}
      </section>
    </>
  );
}
