export const LOCALES = ["fi", "sv", "en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fi";

/** BCP-47 tag for Intl: Finnish/Swedish as used in Finland, Gregorian calendar and Latin digits for Arabic. */
export const INTL: Record<Locale, string> = { fi: "fi-FI", sv: "sv-FI", en: "en-GB", ar: "ar-u-ca-gregory-nu-latn" };

/** First day of the week: Monday in the Nordics and UK, Sunday in the Gulf. */
export const FIRST_DAY: Record<Locale, 0 | 1> = { fi: 1, sv: 1, en: 1, ar: 0 };
/** Weekdays (0 = Sunday) in display order. */
export const weekOrder = (l: Locale) => Array.from({ length: 7 }, (_, i) => (i + FIRST_DAY[l]) % 7);
