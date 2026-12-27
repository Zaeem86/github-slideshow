/**
 * حساب الأوقات المتاحة للحجز. دالة خالصة بلا قاعدة بيانات حتى تُختبر بدقة.
 *
 * القواعد:
 * - إن كان للمحل موظفون لهم ساعات عمل خاصة، فكل موعد يُسند لموظف متاح، وساعات الموظف تُقاطع مع ساعات المحل.
 * - إن لم يكن، فالمحل يستقبل موعداً واحداً في كل وقت ضمن ساعات المحل.
 * - لا أوقات في الماضي أو قبل مهلة الحجز (leadMin).
 */
import { addDays, weekdayOf, zonedTime } from "./time";

export type HoursRow = { staffId: string | null; weekday: number; opens: string; closes: string };
export type Busy = { staffId: string | null; startsAt: Date; endsAt: Date; /** takes everyone's time (the business's own calendar) */ everyone?: boolean };
export type Slot = { start: Date; end: Date; staffIds: (string | null)[] };
type Interval = [number, number];

function dayIntervals(rows: HoursRow[], date: string, tz: string): Interval[] {
  return rows.map((r) => {
    const s = zonedTime(date, r.opens.slice(0, 5), tz).getTime();
    // إغلاق عند منتصف الليل أو بعده (مثل 16:00–00:00 أو 18:00–02:00) يعني اليوم التالي
    const closesNext = r.closes.slice(0, 5) <= r.opens.slice(0, 5);
    const e = zonedTime(closesNext ? addDays(date, 1) : date, r.closes.slice(0, 5), tz).getTime();
    return [s, e] as Interval;
  }).filter(([s, e]) => e > s);
}

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [s1, e1] of a) for (const [s2, e2] of b) {
    const s = Math.max(s1, s2), e = Math.min(e1, e2);
    if (e > s) out.push([s, e]);
  }
  return out;
}

export function computeSlots(o: {
  date: string;
  tz: string;
  durationMin: number;
  hours: HoursRow[];
  busy: Busy[];
  /** موظفون يستقبلون مواعيد (لهم ساعات خاصة). فارغة = المحل كوحدة واحدة */
  staffIds: string[];
  now: Date;
  leadMin?: number;
  stepMin?: number;
}): Slot[] {
  const { date, tz, durationMin } = o;
  const step = (o.stepMin ?? 15) * 60000;
  const dur = durationMin * 60000;
  const earliest = o.now.getTime() + (o.leadMin ?? 60) * 60000;
  const wd = weekdayOf(date);

  const businessRows = o.hours.filter((h) => h.staffId === null);
  const businessToday = dayIntervals(businessRows.filter((h) => h.weekday === wd), date, tz);

  const pool: { staffId: string | null; intervals: Interval[] }[] = o.staffIds.length
    ? o.staffIds.map((sid) => {
        const own = dayIntervals(o.hours.filter((h) => h.staffId === sid && h.weekday === wd), date, tz);
        // إن حدد المحل ساعاته العامة فلا يُحجز خارجها
        return { staffId: sid, intervals: businessRows.length ? intersect(own, businessToday) : own };
      })
    : [{ staffId: null, intervals: businessToday }];

  const slots = new Map<number, (string | null)[]>();
  for (const { staffId, intervals } of pool) {
    const busy = o.busy.filter((b) => (o.staffIds.length ? b.everyone || b.staffId === staffId : true));
    for (const [s, e] of intervals) {
      for (let t = s; t + dur <= e; t += step) {
        if (t < earliest) continue;
        const clash = busy.some((b) => b.startsAt.getTime() < t + dur && b.endsAt.getTime() > t);
        if (clash) continue;
        const list = slots.get(t) ?? [];
        if (!list.includes(staffId)) list.push(staffId);
        slots.set(t, list);
      }
    }
  }
  return [...slots.entries()].sort((a, b) => a[0] - b[0]).map(([t, staffIds]) => ({ start: new Date(t), end: new Date(t + dur), staffIds }));
}
