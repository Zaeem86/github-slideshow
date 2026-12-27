import { fmtDate, fmtDay, fmtLongDate, fmtTime, fmtWeekday, money, num, type Locale } from "@wakeelak/i18n";

/** Date, time and money formatting bound to one language. */
export function formatter(locale: Locale) {
  return {
    money: (minor: number, currency: string) => money(locale, minor, currency),
    num: (n: number) => num(locale, n),
    time: (d: Date, timeZone: string) => fmtTime(locale, d, timeZone),
    date: (d: Date, timeZone: string) => fmtDate(locale, d, timeZone),
    longDate: (d: Date, timeZone: string) => fmtLongDate(locale, d, timeZone),
    dateTime: (d: Date, timeZone: string) => `${fmtLongDate(locale, d, timeZone)} ${fmtTime(locale, d, timeZone)}`,
    day: (iso: string, month: "long" | "short" = "long") => fmtDay(locale, iso, month),
    weekday: (iso: string) => fmtWeekday(locale, iso),
  };
}
export type Formatter = ReturnType<typeof formatter>;
