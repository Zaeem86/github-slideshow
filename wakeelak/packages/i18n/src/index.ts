import { en } from "./messages/en";
import { fi } from "./messages/fi";
import { sv } from "./messages/sv";
import { ar } from "./messages/ar";

import { DEFAULT_LOCALE, FIRST_DAY, INTL, LOCALES, weekOrder, type Locale } from "./locales";

export { DEFAULT_LOCALE, FIRST_DAY, INTL, LOCALES, weekOrder, type Locale };

/** Language names, each written in its own language (for the switcher). */
export const LOCALE_NAMES: Record<Locale, string> = { fi: "Suomi", sv: "Svenska", en: "English", ar: "العربية" };
/** Language names in English (for the agent's system prompt). */
export const LOCALE_ENGLISH: Record<Locale, string> = { fi: "Finnish", sv: "Swedish", en: "English", ar: "Arabic" };

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
export type Vars = Record<string, string | number>;
export type T = (key: MessageKey, vars?: Vars) => string;

export const MESSAGES: Record<Locale, Messages> = { en, fi, sv, ar };

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);
export const toLocale = (v: unknown, fallback: Locale = DEFAULT_LOCALE): Locale => (isLocale(v) ? v : fallback);
export const dirOf = (l: Locale): "rtl" | "ltr" => (l === "ar" ? "rtl" : "ltr");


/** Picks the best supported locale from an Accept-Language header. */
export function fromAcceptLanguage(header: string | null | undefined, fallback: Locale = DEFAULT_LOCALE): Locale {
  if (!header) return fallback;
  const tags = header.split(",").map((p) => {
    const [tag, q] = p.trim().split(";q=");
    return { tag: tag.toLowerCase().split("-")[0], q: q ? Number(q) : 1 };
  }).sort((a, b) => b.q - a.q);
  for (const { tag } of tags) if (isLocale(tag)) return tag;
  return fallback;
}

/**
 * Fills {name} placeholders. A value may hold plural forms, "one:… |other:…" (plus zero/two/few/many for Arabic);
 * the form is chosen by Intl.PluralRules from the `count` variable.
 */
export function format(locale: Locale, template: string, vars?: Vars): string {
  let s = template;
  if (s.includes("|other:") || s.startsWith("other:")) {
    const forms = Object.fromEntries(s.split("|").map((part) => {
      const i = part.indexOf(":");
      return [part.slice(0, i).trim(), part.slice(i + 1)];
    }));
    const n = Number(vars?.count ?? 0);
    const cat = n === 0 && forms.zero !== undefined ? "zero" : new Intl.PluralRules(INTL[locale]).select(n);
    s = forms[cat] ?? forms.other ?? "";
  }
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function translator(locale: Locale): T {
  const dict = MESSAGES[locale];
  return (key, vars) => format(locale, dict[key] ?? MESSAGES.en[key] ?? key, vars);
}

/**
 * Messages that travel as strings (validation errors, thrown errors) are encoded as
 * "key" or "key?{json vars}". A var value starting with "@" is itself a key to translate.
 */
export function msg(key: MessageKey, vars?: Vars): string {
  return vars ? `${key}?${JSON.stringify(vars)}` : key;
}

export function translateMsg(t: T, encoded: string): string {
  const i = encoded.indexOf("?{");
  const key = (i < 0 ? encoded : encoded.slice(0, i)) as MessageKey;
  if (!(key in MESSAGES.en)) return encoded; // already plain text
  let vars: Vars | undefined;
  if (i >= 0) {
    try { vars = JSON.parse(encoded.slice(i + 1)); } catch { vars = undefined; }
    if (vars) for (const [k, v] of Object.entries(vars)) if (typeof v === "string" && v.startsWith("@") && v.slice(1) in MESSAGES.en) vars[k] = t(v.slice(1) as MessageKey);
  }
  return t(key, vars);
}

export * from "./format";
