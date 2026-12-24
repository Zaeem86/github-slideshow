"use client";
import { useTransition } from "react";
import { LOCALES, LOCALE_NAMES } from "@wakeelak/i18n";
import { setLocaleAction } from "@/app/actions/locale";
import { useI18n } from "./I18n";

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, t } = useI18n();
  const [pending, start] = useTransition();
  return (
    <label className={`lang ${className ?? ""}`}>
      <span className="sr-only">{t("common.language")}</span>
      <select id="lang-switch" value={locale} disabled={pending} aria-label={t("common.language")}
        onChange={(e) => { const v = e.target.value; start(() => setLocaleAction(v)); }}>
        {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
      </select>
    </label>
  );
}
