import type { Metadata } from "next";
import { dirOf, MESSAGES, translator } from "@wakeelak/i18n";
import { I18nProvider } from "@/components/I18n";
import { getLocale } from "@/lib/i18n";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await getLocale());
  return { title: t("app.title"), description: t("app.description") };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;700&family=IBM+Plex+Sans+Arabic:wght@400;500;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <I18nProvider locale={locale} messages={MESSAGES[locale]}>{children}</I18nProvider>
      </body>
    </html>
  );
}
