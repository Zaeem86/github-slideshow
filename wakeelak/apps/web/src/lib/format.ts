const LOCALE = "ar-u-ca-gregory-nu-latn";

export function money(minor: number, currency: string) {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
}

export function time(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
}

export function date(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, weekday: "long", day: "numeric", month: "long" }).format(d);
}
