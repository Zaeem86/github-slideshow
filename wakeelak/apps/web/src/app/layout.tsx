import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "وكيلك — موظف ذكي لمحلك",
  description: "وكلاء ذكاء اصطناعي يردون على عملائك، يحجزون المواعيد، ويذكّرون بالفواتير.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
