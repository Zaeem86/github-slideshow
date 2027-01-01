import Link from "next/link";
import { dirOf, MESSAGES, translator, type Locale } from "@wakeelak/i18n";
import { I18nProvider } from "./I18n";
import { Hologram } from "./Hologram";
import { DEFAULT_ASSISTANT_NAME } from "@/lib/backdrop";
import { getT } from "@/lib/i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { LegalLinks } from "./LegalLinks";

/** `locale` fixes the language (an invitation opens in the language it was sent in); otherwise the visitor's own. */
export async function AuthShell({ title, children, locale }: { title: string; children: React.ReactNode; locale?: Locale }) {
  const t = locale ? translator(locale) : (await getT()).t;
  const shell = (
    <div className="auth holo-on" {...(locale ? { lang: locale, dir: dirOf(locale) } : {})}>
      <aside className="side">
        <Hologram theme="cyan" name={DEFAULT_ASSISTANT_NAME} />
        <Link href="/" className="logo">{t("app.name")}</Link>
        <div className="holo-anchor" data-holo-anchor />
        <div>
          <h2>{t("auth.sideTitle")}</h2>
          <ul>
            <li>{t("auth.side1")}</li>
            <li>{t("auth.side2")}</li>
            <li>{t("auth.side3")}</li>
          </ul>
        </div>
        <p className="small" style={{ opacity: 0.8, margin: 0 }}>{t("auth.sideNote")}</p>
      </aside>
      <main className="form">
        <div>
          {!locale && <LanguageSwitcher className="auth-lang" />}
          <h1>{title}</h1>
          {children}
          <LegalLinks t={t} className="small" />
        </div>
      </main>
    </div>
  );
  return locale ? <I18nProvider locale={locale} messages={MESSAGES[locale]}>{shell}</I18nProvider> : shell;
}
