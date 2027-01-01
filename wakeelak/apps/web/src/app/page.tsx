import Link from "next/link";
import { Hologram } from "@/components/Hologram";
import { DEFAULT_ASSISTANT_NAME, holoTheme } from "@/lib/backdrop";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { LegalLinks } from "@/components/LegalLinks";
import { getCurrentUser } from "@/lib/auth";
import { getT } from "@/lib/i18n";

export default async function Home() {
  const user = await getCurrentUser();
  const { t } = await getT();
  const theme = holoTheme(user?.business.backdrop ?? "cyan");
  return (
    <div className={theme ? "holo-on" : undefined}>
      {theme && <Hologram theme={theme} name={user?.business.assistantName ?? DEFAULT_ASSISTANT_NAME} className="holo-page" />}
      <header className="top">
        <div className="in">
          <Link href="/" className="logo">{t("app.name")}</Link>
          <nav>
            <LanguageSwitcher />
            {user ? (
              <Link href="/dashboard" className="btn">{t("landing.dashboard")}</Link>
            ) : (
              <>
                <Link href="/login" className="link">{t("auth.loginTitle")}</Link>
                <Link href="/signup" className="btn">{t("landing.startFree")}</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>
        {theme && <div className="holo-anchor" data-holo-anchor />}
        <section className="hero">
          <div>
            <h1>{t("landing.heroTitle")}</h1>
            <p className="lead">{t("landing.heroLead")}</p>
            <Link href="/signup" className="btn">{t("landing.cta")}</Link>
          </div>
          <div className="card bubbles" aria-label={t("landing.exampleLabel")}>
            <div className="b c">{t("landing.ex1")}</div>
            <div className="b a">{t("landing.ex2")}</div>
            <div className="b c">{t("landing.ex3")}</div>
            <div className="b a">{t("landing.ex4")}</div>
            <p className="small mute" style={{ margin: 0 }}>{t("landing.exampleNote")}</p>
          </div>
        </section>
        <section className="feat">
          <div className="card"><h3>{t("landing.f1Title")}</h3><p className="mute">{t("landing.f1Body")}</p></div>
          <div className="card"><h3>{t("landing.f2Title")}</h3><p className="mute">{t("landing.f2Body")}</p></div>
          <div className="card"><h3>{t("landing.f3Title")}</h3><p className="mute">{t("landing.f3Body")}</p></div>
        </section>
      </main>
      <footer className="site-foot">
        <LegalLinks t={t} />
      </footer>
    </div>
  );
}
