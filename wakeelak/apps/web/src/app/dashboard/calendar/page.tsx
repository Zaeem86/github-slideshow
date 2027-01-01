import { translateMsg } from "@wakeelak/i18n";
import Link from "next/link";
import { addDays, localDate, localTime, weekdayOf } from "@wakeelak/agent";
import { bookManualAction, moveAction, setStatusAction } from "@/app/actions/calendar";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { requireUser } from "@/lib/auth";
import { calendarSetup, dayAppointments, dayBusy, dayCounts, listCalendarConnections } from "@/lib/data/calendar";
import { formatter } from "@/lib/format";
import { getT, pageTitle } from "@/lib/i18n";
import { REMINDER_STATUS } from "@/lib/invoice-labels";
import { can } from "@/lib/permissions";
import { FIRST_DAY, weekdayNames, type MessageKey } from "@wakeelak/i18n";

export const generateMetadata = pageTitle("nav.calendar");

const STATUS: Record<string, [MessageKey, string]> = {
  confirmed: ["appt.confirmed", "ok"], pending: ["appt.pending", "warn"], completed: ["appt.completed", "co"], no_show: ["appt.no_show", "bad"], cancelled: ["appt.cancelled", "mute"],
};
const REM_LABEL: Record<string, MessageKey> = { appointment_24h: "cal.rem24h", appointment_2h: "cal.rem2h" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ d?: string; cancelled?: string }> }) {
  const user = await requireUser();
  const { t, locale } = await getT();
  const fmt = formatter(locale);
  const DAYS = weekdayNames(locale);
  const apptCount = (n: number) => t("cal.count", { count: n });
  const tz = user.business.timezone;
  const today = localDate(new Date(), tz);
  const sp = await searchParams;
  const q = sp.d;
  const showCancelled = sp.cancelled === "1";
  const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today;
  const weekStart = addDays(date, -((weekdayOf(date) - FIRST_DAY[locale] + 7) % 7));
  const [allAppts, counts, setup, busy, connections] = await Promise.all([
    dayAppointments(user.business.id, date, tz),
    dayCounts(user.business.id, weekStart, 7, tz),
    calendarSetup(user.business.id),
    dayBusy(user.business.id, date, tz),
    listCalendarConnections(user.business.id),
  ]);
  // a calendar that stopped syncing can mean double bookings, so say it here
  const broken = connections.filter((c) => c.status === "reconnect" && (c.userId === user.id || can(user.role, "team:manage")));
  const cancelledCount = allAppts.filter((a) => a.status === "cancelled").length;
  const appts = showCancelled ? allAppts : allAppts.filter((a) => a.status !== "cancelled");
  const manage = can(user.role, "calendar:manage");
  const columns = [
    ...setup.staff.map((s) => ({ id: s.id as string | null, name: s.name })),
    ...(appts.some((a) => a.staffId === null || !setup.staff.some((s) => s.id === a.staffId)) || !setup.staff.length
      ? [{ id: null, name: setup.staff.length ? t("cal.noStaff") : t("nav.calendar") }] : []),
  ];
  const inColumn = (col: string | null) => appts.filter((a) => (col ? a.staffId === col : !a.staffId || !setup.staff.some((s) => s.id === a.staffId)));
  const active = appts.filter((a) => a.status !== "cancelled").length;

  return (
    <>
      <AutoRefresh ms={15000} />
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <div>
          <h1 style={{ margin: 0 }}>{t("nav.calendar")}</h1>
          <p className="mute" style={{ margin: "4px 0 0" }}>{fmt.weekday(date)} · {active ? apptCount(active) : t("cal.none")}
            {cancelledCount > 0 && (
              <> · <Link href={`/dashboard/calendar?d=${date}${showCancelled ? "" : "&cancelled=1"}`}>{showCancelled ? t("cal.hideCancelled") : t("cal.showCancelled", { count: cancelledCount })}</Link></>
            )}</p>
        </div>
        <div className="inline">
          <Link className="btn ghost sm" href={`/dashboard/calendar?d=${addDays(date, -1)}`} aria-label={t("cal.prevDay")}>{t("cal.prevArrow")}</Link>
          {date !== today && <Link className="btn ghost sm" href="/dashboard/calendar">{t("cal.today")}</Link>}
          <Link className="btn ghost sm" href={`/dashboard/calendar?d=${addDays(date, 1)}`} aria-label={t("cal.nextDay")}>{t("cal.nextArrow")}</Link>
          <form className="inline" action="/dashboard/calendar">
            <input type="date" name="d" defaultValue={date} aria-label={t("cal.goToDate")} style={{ margin: 0, width: "auto" }} />
            <button className="btn ghost sm">{t("cal.go")}</button>
          </form>
          {manage && <Link className="btn ghost sm" href="/dashboard/calendar/sync">{t("sync.title")}</Link>}
          {can(user.role, "settings:edit") && <Link className="btn ghost sm" href="/dashboard/hours">{t("hours.title")}</Link>}
        </div>
      </div>

      {broken.length > 0 && (
        <p className="msg warn plan-banner" role="status"><span>{t("sync.broken", { names: broken.map((c) => c.name).join(t("common.listSep")) })}</span><Link href="/dashboard/calendar/sync">{t("sync.title")}</Link></p>
      )}

      <nav className="week" aria-label={t("cal.week")}>
        {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => (
          <Link key={d} href={`/dashboard/calendar?d=${d}`} aria-current={d === date ? "date" : undefined} className={d === today ? "today" : undefined}>
            <span>{DAYS[weekdayOf(d)]}</span>
            <b>{Number(d.slice(8))}</b>
            <small>{counts[d] ? apptCount(counts[d]) : "—"}</small>
          </Link>
        ))}
      </nav>

      <div className="cal" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(240px, 1fr))` }}>
        {columns.map((col) => {
          const list = inColumn(col.id);
          // a bookable member's own calendar shows in their column; anyone else's takes everyone's time
          const taken = busy.filter((x) => x.userId === col.id || !setup.staff.some((s) => s.id === x.userId));
          return (
            <section key={col.id ?? "none"} className="card calcol">
              <h2>{col.name}</h2>
              {list.length === 0 && taken.length === 0 && <p className="empty">{t("cal.noneShort")}</p>}
              {list.map((a) => {
                const [label, cls] = STATUS[a.status] ? [t(STATUS[a.status][0]), STATUS[a.status][1]] : [a.status, "co"];
                const live = a.status === "pending" || a.status === "confirmed";
                const review = a.reminders.find((r) => r.template === "review_request");
                const visitReminders = a.reminders.filter((r) => r !== review);
                return (
                  <article key={a.id} className={`appt ${a.status}`}>
                    <div className="appt-h">
                      <b dir="ltr">{localTime(a.startsAt, tz)}–{localTime(a.endsAt, tz)}</b>
                      <span className={`st ${cls}`}>{label}</span>
                    </div>
                    <div><b>{a.customer ?? t("home.customer")}</b>{a.phone && <span className="small mute" dir="ltr" style={{ marginInline: 4 }}>{a.phone}</span>}</div>
                    <div className="small">{a.service ?? t("cal.deletedService")}{a.source === "agent" && <span className="tag">{t("cal.byAgent")}</span>}</div>
                    {a.notes && <div className="small mute">{a.notes}</div>}
                    {review && (
                      <div className="small mute" title={translateMsg(t, review.note ?? "")}>
                        {t("cal.review")} {REMINDER_STATUS[review.status] ? t(REMINDER_STATUS[review.status]) : review.status}
                      </div>
                    )}
                    {visitReminders.length > 0 && (
                      <div className="small mute">
                        {t("cal.reminder")} {visitReminders.map((r) => `${REM_LABEL[r.template] ? t(REM_LABEL[r.template]) : r.template} ${REMINDER_STATUS[r.status] ? t(REMINDER_STATUS[r.status]) : r.status}`).join(t("common.listSep"))}
                        {visitReminders.some((r) => r.status === "failed") && <span title={translateMsg(t, visitReminders.find((r) => r.status === "failed")?.note ?? "")}> ⓘ</span>}
                      </div>
                    )}
                    {a.conversationId && <Link className="small" href={`/dashboard/inbox/${a.conversationId}`}>{t("cal.conversation")}</Link>}
                    {/* "Done" pressed by mistake: "No-show" still stops the review request while it is waiting */}
                    {manage && a.status === "completed" && review?.status === "pending" && (
                      <div className="appt-actions"><StatusBtn id={a.id} status="no_show" label={t("appt.no_show")} /></div>
                    )}
                    {manage && live && (
                      <div className="appt-actions">
                        {a.status === "pending" && <StatusBtn id={a.id} status="confirmed" label={t("cal.confirm")} />}
                        <StatusBtn id={a.id} status="completed" label={t("cal.done")} />
                        <StatusBtn id={a.id} status="no_show" label={t("appt.no_show")} />
                        <StatusBtn id={a.id} status="cancelled" label={t("common.cancel")} danger />
                        <details className="move">
                          <summary>{t("cal.move")}</summary>
                          <ActionForm action={moveAction} submit={t("cal.moveSubmit")}>
                            <input type="hidden" name="id" value={a.id} />
                            <div className="grid2">
                              <label>{t("cal.date")}<input type="date" name="date" defaultValue={localDate(a.startsAt, tz)} required /></label>
                              <label>{t("cal.time")}<input type="time" name="time" defaultValue={localTime(a.startsAt, tz)} required step={300} /></label>
                            </div>
                          </ActionForm>
                        </details>
                      </div>
                    )}
                  </article>
                );
              })}
              {taken.map((x, i) => (
                <div key={`busy-${i}`} className="appt busy small mute">
                  <b dir="ltr">{localDate(x.startsAt, tz) < date ? "00:00" : localTime(x.startsAt, tz)}–{localDate(x.endsAt, tz) > date ? "24:00" : localTime(x.endsAt, tz)}</b>
                  <span>{t("sync.busy", { name: x.name })}</span>
                </div>
              ))}
            </section>
          );
        })}
      </div>

      {manage && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>{t("cal.manual")}</h2>
          {setup.services.length === 0 ? <p className="empty">{t("cal.addServiceFirst")}</p> : (
            <ActionForm action={bookManualAction} submit={t("cal.book")}>
              <div className="grid2">
                <label>{t("f.customerName")}<input id="b-name" name="customerName" required minLength={2} maxLength={80} /></label>
                <label>{t("cal.customerPhone")}<span className="hint">{t("cal.customerPhoneHint")}</span><input id="b-phone" name="phone" dir="ltr" inputMode="tel" placeholder="+358 40…" /></label>
                <label>{t("cal.service")}
                  <select id="b-service" name="serviceId" required>
                    {setup.services.map((s) => <option key={s.id} value={s.id}>{s.name} ({t("cal.minutes", { count: s.durationMin })})</option>)}
                  </select>
                </label>
                {setup.staff.length > 0 && (
                  <label>{t("cal.staff")}
                    <select id="b-staff" name="staffId" defaultValue="any">
                      <option value="any">{t("cal.anyStaff")}</option>
                      {setup.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                )}
                <label>{t("cal.date")}<input id="b-date" name="date" type="date" defaultValue={date} required /></label>
                <label>{t("cal.time")}<input id="b-time" name="time" type="time" required step={300} /></label>
              </div>
              <label>{t("cal.notes")}<input id="b-notes" name="notes" maxLength={500} /></label>
              <p className="hint" style={{ margin: 0 }}>{t("cal.manualHint")}</p>
            </ActionForm>
          )}
        </section>
      )}
    </>
  );
}

function StatusBtn({ id, status, label, danger }: { id: string; status: string; label: string; danger?: boolean }) {
  return (
    <form action={setStatusAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={`btn sm ${danger ? "danger" : "ghost"}`}>{label}</button>
    </form>
  );
}
