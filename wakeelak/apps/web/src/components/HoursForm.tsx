import { weekdayNames, weekOrder } from "@wakeelak/i18n";
import { saveHoursAction } from "@/app/actions/calendar";
import { ActionForm } from "@/components/ActionForm";
import { getT } from "@/lib/i18n";

type Row = { weekday: number; opens: string; closes: string };

/** Weekly opening-hours editor: per day a first period and an optional second one. */
export async function HoursForm({ rows, staffId, prefix, submit }: { rows: Row[]; staffId?: string; prefix: string; submit: string }) {
  const { t, locale } = await getT();
  const DAYS = weekdayNames(locale);
  return (
    <ActionForm action={saveHoursAction} submit={submit} keepOnSuccess>
      {staffId && <input type="hidden" name="staffId" value={staffId} />}
      <div className="hours">
        {weekOrder(locale).map((d) => {
          const day = DAYS[d];
          const r = rows.filter((x) => x.weekday === d);
          const v = (i: number, k: "opens" | "closes") => r[i]?.[k]?.slice(0, 5) ?? "";
          return (
            <fieldset key={d} className="hrow">
              <legend className="sr">{day}</legend>
              <label className="hday"><input type="checkbox" name={`d${d}_open`} defaultChecked={r.length > 0} id={`${prefix}-d${d}`} /> {day}</label>
              <span className="hper">
                <input type="time" name={`d${d}_o1`} defaultValue={v(0, "opens") || "09:00"} aria-label={t("hours.opens", { day })} />
                <span aria-hidden="true">–</span>
                <input type="time" name={`d${d}_c1`} defaultValue={v(0, "closes") || "17:00"} aria-label={t("hours.closes", { day })} />
              </span>
              <span className="hper second">
                <input type="time" name={`d${d}_o2`} defaultValue={v(1, "opens")} aria-label={t("hours.opens2", { day })} />
                <span aria-hidden="true">–</span>
                <input type="time" name={`d${d}_c2`} defaultValue={v(1, "closes")} aria-label={t("hours.closes2", { day })} />
              </span>
            </fieldset>
          );
        })}
      </div>
      <p className="hint" style={{ margin: 0 }}>{t("hours.hint")}</p>
    </ActionForm>
  );
}
