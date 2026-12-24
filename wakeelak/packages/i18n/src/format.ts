import { INTL, type Locale } from "./locales";

export function money(locale: Locale, minor: number, currency: string) {
  const whole = minor % 100 === 0; // whole amounts without ".00"
  return new Intl.NumberFormat(INTL[locale], { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(minor / 100);
}

export function num(locale: Locale, n: number) {
  return new Intl.NumberFormat(INTL[locale]).format(n);
}

export function fmtTime(locale: Locale, d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
}

/** "perjantai 25. joulukuuta" / "Friday 25 December" */
export function fmtDate(locale: Locale, d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone, weekday: "long", day: "numeric", month: "long" }).format(d);
}

export function fmtLongDate(locale: Locale, d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone, day: "numeric", month: "long", year: "numeric" }).format(d);
}

export function fmtDateTime(locale: Locale, d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}

/** Calendar day "2026-12-25" shown as "25 December" (no time zone shift). */
export function fmtDay(locale: Locale, iso: string, month: "long" | "short" = "long") {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone: "UTC", day: "numeric", month }).format(new Date(`${iso}T12:00:00Z`));
}

/** Calendar day "2026-12-25" with weekday. */
export function fmtWeekday(locale: Locale, iso: string) {
  return new Intl.DateTimeFormat(INTL[locale], { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${iso}T12:00:00Z`));
}

/** Weekday names, index 0 = Sunday. */
export function weekdayNames(locale: Locale, style: "long" | "short" = "long") {
  const f = new Intl.DateTimeFormat(INTL[locale], { timeZone: "UTC", weekday: style });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 0, 4 + i)))); // 2026-01-04 is a Sunday
}
