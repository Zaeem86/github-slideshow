const LOCALE = "ar-u-ca-gregory-nu-latn";

export function money(minor: number, currency: string) {
  // المبالغ الصحيحة بلا «.00»
  const whole = minor % 100 === 0;
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(minor / 100);
}

export function time(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
}

export function date(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, weekday: "long", day: "numeric", month: "long" }).format(d);
}

export function longDate(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(LOCALE, { timeZone, day: "numeric", month: "long", year: "numeric" }).format(d);
}
