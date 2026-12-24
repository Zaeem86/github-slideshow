import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { fromAcceptLanguage, isLocale, translator, type Locale, type MessageKey, type T } from "@wakeelak/i18n";
import { getCurrentUser } from "./auth";

export const LOCALE_COOKIE = "wk_locale";

/**
 * Dashboard/UI language: the user's own choice → the switcher cookie → the business's language
 * → the browser's Accept-Language → Finnish.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const user = await getCurrentUser();
  if (isLocale(user?.locale)) return user.locale;
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(cookie)) return cookie;
  if (isLocale(user?.business.locale)) return user.business.locale;
  return fromAcceptLanguage((await headers()).get("accept-language"));
});

export async function getT(): Promise<{ locale: Locale; t: T }> {
  const locale = await getLocale();
  return { locale, t: translator(locale) };
}

/** `export const generateMetadata = pageTitle("nav.inbox")` → "Conversations — Wakeelak" */
export function pageTitle(key: MessageKey) {
  return async () => {
    const { t } = await getT();
    return { title: `${t(key)} — ${t("app.name")}` };
  };
}
