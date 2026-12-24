import Link from "next/link";
import { getT } from "@/lib/i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { LegalLinks } from "./LegalLinks";

export async function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  const { t } = await getT();
  return (
    <div className="auth">
      <aside className="side">
        <Link href="/" className="logo">{t("app.name")}</Link>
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
          <LanguageSwitcher className="auth-lang" />
          <h1>{title}</h1>
          {children}
          <LegalLinks t={t} className="small" />
        </div>
      </main>
    </div>
  );
}
