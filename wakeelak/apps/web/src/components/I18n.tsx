"use client";
import { createContext, useContext, useMemo } from "react";
import { format, type Locale, type MessageKey, type Messages, type T } from "@wakeelak/i18n";

const Ctx = createContext<{ locale: Locale; t: T } | null>(null);

/** Gives client components the current language. The server passes in only that language's messages. */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, t: ((key: MessageKey, vars) => format(locale, messages[key] ?? key, vars)) as T }), [locale, messages]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}
