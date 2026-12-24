import { getT } from "@/lib/i18n";

export async function Denied() {
  const { t } = await getT();
  return (
    <section className="card" style={{ maxWidth: 560 }}>
      <h1>{t("denied.title")}</h1>
      <p className="mute" style={{ margin: 0 }}>{t("denied.body")}</p>
    </section>
  );
}
