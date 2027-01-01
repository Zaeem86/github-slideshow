import Link from "next/link";
import type { Locale, T } from "@wakeelak/i18n";

/** Links to the three legal pages. With `lang`, the pages open in that language (customer-facing surfaces). */
export function LegalLinks({ t, lang, className, target }: { t: T; lang?: Locale; className?: string; target?: "_blank" }) {
  const q = lang ? `?lang=${lang}` : "";
  const rel = target ? "noopener" : undefined;
  return (
    <nav className={`legal-links ${className ?? ""}`} aria-label={t("legal.footerNav")}>
      <Link href={`/privacy${q}`} target={target} rel={rel}>{t("legal.privacy")}</Link>
      <Link href={`/terms${q}`} target={target} rel={rel}>{t("legal.terms")}</Link>
      <Link href={`/cookies${q}`} target={target} rel={rel}>{t("legal.cookies")}</Link>
    </nav>
  );
}
