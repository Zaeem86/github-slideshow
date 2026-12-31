import Link from "next/link";
import { isLocale, translator } from "@wakeelak/i18n";
import { AuthShell } from "@/components/AuthShell";
import { getLocale, pageTitle } from "@/lib/i18n";

export const generateMetadata = pageTitle("acct.doneTitle");

export default async function EmailConfirmedPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const { lang } = await searchParams;
  const locale = isLocale(lang) ? lang : await getLocale();
  const t = translator(locale);
  return (
    <AuthShell title={t("acct.doneTitle")} locale={locale}>
      <p>{t("acct.doneBody")}</p>
      <p><Link href="/dashboard" className="btn">{t("acct.continue")}</Link></p>
    </AuthShell>
  );
}
