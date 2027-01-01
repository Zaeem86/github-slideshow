import { describe, expect, it } from "vitest";
import { addDays, computeSlots, isValidDate, localDate, localTime, weekdayOf, zonedTime, type HoursRow } from "@wakeelak/agent";

const TZ = "Asia/Riyadh"; // UTC+3 بلا توقيت صيفي
const DATE = "2026-12-23"; // الأربعاء
const at = (hhmm: string, date = DATE, tz = TZ) => zonedTime(date, hhmm, tz);
const times = (slots: { start: Date }[], tz = TZ) => slots.map((s) => localTime(s.start, tz));
const biz = (weekday: number, opens: string, closes: string): HoursRow => ({ staffId: null, weekday, opens: `${opens}:00`, closes: `${closes}:00` });
const early = new Date("2026-12-01T00:00:00Z");

describe("التوقيت", () => {
  it("يحوّل الوقت المحلي إلى UTC والعكس", () => {
    expect(at("16:30").toISOString()).toBe("2026-12-23T13:30:00.000Z");
    expect(localDate(new Date("2026-12-23T22:30:00Z"), TZ)).toBe("2026-12-24");
    expect(localTime(new Date("2026-12-23T22:30:00Z"), TZ)).toBe("01:30");
  });
  it("يتعامل مع التوقيت الصيفي", () => {
    // القاهرة تطبّق التوقيت الصيفي (UTC+3 صيفاً، UTC+2 شتاءً)
    expect(zonedTime("2026-07-15", "10:00", "Africa/Cairo").toISOString()).toBe("2026-07-15T07:00:00.000Z");
    expect(zonedTime("2026-12-15", "10:00", "Africa/Cairo").toISOString()).toBe("2026-12-15T08:00:00.000Z");
  });
  it("الأيام والتواريخ", () => {
    expect(weekdayOf(DATE)).toBe(3);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidDate("2026-13-01")).toBe(false); // كان يرمي خطأ بدل false
    expect(isValidDate("2026-00-10")).toBe(false);
  });
});

describe("الأوقات المتاحة", () => {
  const base = { date: DATE, tz: TZ, now: early, staffIds: [] as string[], busy: [] };

  it("ضمن ساعات العمل، كل 15 دقيقة، والخدمة تنتهي قبل الإغلاق", () => {
    const s = computeSlots({ ...base, durationMin: 60, hours: [biz(3, "10:00", "12:00")] });
    expect(times(s)).toEqual(["10:00", "10:15", "10:30", "10:45", "11:00"]);
  });

  it("يوم مغلق لا أوقات فيه", () => {
    expect(computeSlots({ ...base, durationMin: 30, hours: [biz(4, "10:00", "12:00")] })).toEqual([]);
  });

  it("فترتان في اليوم (استراحة الظهر)", () => {
    const s = computeSlots({ ...base, durationMin: 60, hours: [biz(3, "09:00", "10:00"), biz(3, "16:00", "17:00")] });
    expect(times(s)).toEqual(["09:00", "16:00"]);
  });

  it("الإغلاق بعد منتصف الليل", () => {
    const s = computeSlots({ ...base, durationMin: 60, hours: [biz(3, "22:00", "01:00")] });
    expect(times(s)).toEqual(["22:00", "22:15", "22:30", "22:45", "23:00", "23:15", "23:30", "23:45", "00:00"]);
  });

  it("يستبعد المواعيد المحجوزة والمتداخلة", () => {
    const s = computeSlots({ ...base, durationMin: 30, hours: [biz(3, "10:00", "12:00")], busy: [{ staffId: null, startsAt: at("10:30"), endsAt: at("11:15") }] });
    expect(times(s)).toEqual(["10:00", "11:15", "11:30"]);
  });

  it("لا أوقات في الماضي أو قبل مهلة الساعة", () => {
    const s = computeSlots({ ...base, now: at("10:20"), durationMin: 30, hours: [biz(3, "10:00", "12:00")] });
    expect(times(s)).toEqual(["11:30"]); // 10:20 + 60 دقيقة = 11:20 ← أول وقت 11:30
  });

  it("عدة موظفين: الوقت متاح إن كان أي موظف متاحاً، وساعات الموظف داخل ساعات المحل", () => {
    const hours: HoursRow[] = [
      biz(3, "10:00", "14:00"),
      { staffId: "sara", weekday: 3, opens: "09:00:00", closes: "12:00:00" },
      { staffId: "noura", weekday: 3, opens: "11:00:00", closes: "13:00:00" },
    ];
    const busy = [{ staffId: "sara", startsAt: at("10:00"), endsAt: at("11:00") }];
    const s = computeSlots({ ...base, durationMin: 60, hours, busy, staffIds: ["sara", "noura"] });
    const byTime = Object.fromEntries(s.map((x) => [localTime(x.start, TZ), x.staffIds]));
    expect(byTime["09:00"]).toBeUndefined(); // قبل فتح المحل
    expect(byTime["10:00"]).toBeUndefined(); // سارة مشغولة ونورة لم تبدأ
    expect(byTime["11:00"]).toEqual(["sara", "noura"]);
    expect(byTime["12:00"]).toEqual(["noura"]);
    expect(Object.keys(byTime).at(-1)).toBe("12:00");
  });
});
