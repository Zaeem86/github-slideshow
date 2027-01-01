import Link from "next/link";
import { dirOf, INTL, isLocale, MESSAGES, translator } from "@wakeelak/i18n";
import { getLocale } from "@/lib/i18n";
import { LEGAL_DOCS, LEGAL_VERSION, legalVars, voiceRecipient, type LegalDocName } from "@/lib/legal";
import { I18nProvider } from "./I18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { LegalLinks } from "./LegalLinks";

export type LegalSearch = Promise<{ lang?: string | string[] }>;

/** `?lang=` (from the chat and the invoice page, in the business's customer language) wins over the visitor's settings. */
async function legalLocale(searchParams: LegalSearch) {
  const { lang } = await searchParams;
  return isLocale(lang) ? { locale: lang, fixed: true } : { locale: await getLocale(), fixed: false };
}

export function legalMetadata(doc: LegalDocName) {
  return async ({ searchParams }: { searchParams: LegalSearch }) => {
    const t = translator((await legalLocale(searchParams)).locale);
    return { title: `${t(LEGAL_DOCS[doc].title)} — ${t("app.name")}` };
  };
}

export async function LegalPage({ doc, searchParams }: { doc: LegalDocName; searchParams: LegalSearch }) {
  const { locale, fixed } = await legalLocale(searchParams);
  const t = translator(locale);
  const { vars, missing } = legalVars();
  const date = new Intl.DateTimeFormat(INTL[locale], { timeZone: "UTC", dateStyle: "long" }).format(new Date(`${LEGAL_VERSION}T12:00:00Z`));
  const v = { ...vars, date };
  const { title, sections } = LEGAL_DOCS[doc];
  return (
    <I18nProvider locale={locale} messages={MESSAGES[locale]}>
      <div lang={locale} dir={dirOf(locale)}>
        <header className="top">
          <div className="in">
            <Link href="/" className="logo">{t("app.name")}</Link>
            {!fixed && <nav><LanguageSwitcher /></nav>}
          </div>
        </header>
        <main className="legal">
          {missing.length > 0 && <p className="msg warn" role="alert">{t("legal.notConfigured")} <code dir="ltr">{missing.join(", ")}</code></p>}
          <h1>{t(title)}</h1>
          <p className="mute small">{t("legal.updated", v)}</p>
          {sections.map((s, i) => (
            <section key={i}>
              {s.h && <h2>{t(s.h, v)}</h2>}
              {s.blocks.map((b, j) => typeof b === "string"
                ? <p key={j}>{t(b, v)}</p>
                : <ul key={j}>{b.ul.map((k) => <li key={k}>{t(voiceRecipient(k), v)}</li>)}</ul>)}
            </section>
          ))}
          <section className="card">
            <h2>{t("legal.controller")}</h2>
            <p style={{ margin: 0 }}>{t("legal.contactLine", v)}</p>
          </section>
          <LegalLinks t={t} lang={fixed ? locale : undefined} />
        </main>
      </div>
    </I18nProvider>
  );
}
