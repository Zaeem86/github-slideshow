import type { Metadata } from "next";
import { dirOf, MESSAGES, translator } from "@wakeelak/i18n";
import { I18nProvider } from "@/components/I18n";
import { getLocale } from "@/lib/i18n";
// Fonts are served from our own server (no requests to third parties: see the cookie policy)
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await getLocale());
  return { title: t("app.title"), description: t("app.description") };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body>
        <I18nProvider locale={locale} messages={MESSAGES[locale]}>{children}</I18nProvider>
      </body>
    </html>
  );
}
