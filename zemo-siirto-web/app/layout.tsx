import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./theme.css";
import { THEME_BOOT } from "@/lib/theme-boot";

export const metadata: Metadata = {
  title: { default: "ZEMO | Auton siirto Suomessa", template: "%s · ZEMO" },
  description: "Nopea ja luotettava auton siirto koko Suomessa. Tarkastettu kuljettaja ajaa autosi perille."
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fi" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
    <body>{children}</body>
  </html>;
}
