import { saveHoursAction } from "@/app/actions/calendar";
import { ActionForm } from "@/components/ActionForm";

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
type Row = { weekday: number; opens: string; closes: string };

/** محرر ساعات العمل لأسبوع: لكل يوم فترة أولى وفترة ثانية اختيارية. */
export function HoursForm({ rows, staffId, prefix, submit }: { rows: Row[]; staffId?: string; prefix: string; submit: string }) {
  return (
    <ActionForm action={saveHoursAction} submit={submit} keepOnSuccess>
      {staffId && <input type="hidden" name="staffId" value={staffId} />}
      <div className="hours">
        {DAYS.map((day, d) => {
          const r = rows.filter((x) => x.weekday === d);
          const t = (i: number, k: "opens" | "closes") => r[i]?.[k]?.slice(0, 5) ?? "";
          return (
            <fieldset key={d} className="hrow">
              <legend className="sr">{day}</legend>
              <label className="hday"><input type="checkbox" name={`d${d}_open`} defaultChecked={r.length > 0} id={`${prefix}-d${d}`} /> {day}</label>
              <span className="hper">
                <input type="time" name={`d${d}_o1`} defaultValue={t(0, "opens") || "09:00"} aria-label={`${day}: يفتح`} />
                <span aria-hidden="true">–</span>
                <input type="time" name={`d${d}_c1`} defaultValue={t(0, "closes") || "17:00"} aria-label={`${day}: يغلق`} />
              </span>
              <span className="hper second">
                <input type="time" name={`d${d}_o2`} defaultValue={t(1, "opens")} aria-label={`${day}: فترة ثانية تفتح`} />
                <span aria-hidden="true">–</span>
                <input type="time" name={`d${d}_c2`} defaultValue={t(1, "closes")} aria-label={`${day}: فترة ثانية تغلق`} />
              </span>
            </fieldset>
          );
        })}
      </div>
      <p className="hint" style={{ margin: 0 }}>الفترة الثانية اختيارية (مثلاً بعد استراحة الظهر). الإغلاق عند 00:00 يعني منتصف الليل.</p>
    </ActionForm>
  );
}
