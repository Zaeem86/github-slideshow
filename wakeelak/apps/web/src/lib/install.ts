import type { Metadata, Viewport } from "next";

/** Lets the team add the dashboard to a phone's home screen. Not on customers' pages (chat, invoice). */
export const INSTALLABLE: Metadata = { manifest: "/app.webmanifest", appleWebApp: { capable: true, title: "Wakeelak" } };
export const INSTALL_VIEWPORT: Viewport = { themeColor: "#0b1650" };
