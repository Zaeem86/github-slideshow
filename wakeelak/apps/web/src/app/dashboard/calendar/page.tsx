import Link from "next/link";
import { addDays, localDate, localTime, weekdayOf } from "@wakeelak/agent";
import { bookManualAction, moveAction, setStatusAction } from "@/app/actions/calendar";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { requireUser } from "@/lib/auth";
import { calendarSetup, dayAppointments, dayCounts } from "@/lib/data/calendar";
import { can } from "@/lib/permissions";

export const metadata = { title: "المواعيد — وكيلك" };

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const STATUS: Record<string, [string, string]> = {
  confirmed: ["مؤكد", "ok"], pending: ["بانتظار التأكيد", "warn"], completed: ["تم", "co"], no_show: ["لم يحضر", "bad"], cancelled: ["ملغي", "mute"],
};
const REM: Record<string, string> = { pending: "مجدول", sent: "أُرسل", failed: "فشل", cancelled: "أُلغي" };
const REM_LABEL: Record<string, string> = { appointment_24h: "قبل يوم", appointment_2h: "قبل ساعتين" };

/** «موعد»، «موعدان»، «3 مواعيد»، «11 موعداً» */
function apptCount(n: number) {
  if (n === 1) return "موعد واحد";
  if (n === 2) return "موعدان";
  if (n >= 3 && n <= 10) return `${n} مواعيد`;
  return `${n} موعداً`;
}

const dayLabel = (d: string) => new Intl.DateTimeFormat("ar-u-ca-gregory-nu-latn", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${d}T12:00:00Z`));

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ d?: string; cancelled?: string }> }) {
  const user = await requireUser();
  const tz = user.business.timezone;
  const today = localDate(new Date(), tz);
  const sp = await searchParams;
  const q = sp.d;
  const showCancelled = sp.cancelled === "1";
  const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today;
  const weekStart = addDays(date, -weekdayOf(date));
  const [allAppts, counts, setup] = await Promise.all([
    dayAppointments(user.business.id, date, tz),
    dayCounts(user.business.id, weekStart, 7, tz),
    calendarSetup(user.business.id),
  ]);
  const cancelledCount = allAppts.filter((a) => a.status === "cancelled").length;
  const appts = showCancelled ? allAppts : allAppts.filter((a) => a.status !== "cancelled");
  const manage = can(user.role, "calendar:manage");
  const columns = [
    ...setup.staff.map((s) => ({ id: s.id as string | null, name: s.name })),
    ...(appts.some((a) => a.staffId === null || !setup.staff.some((s) => s.id === a.staffId)) || !setup.staff.length
      ? [{ id: null, name: setup.staff.length ? "بلا موظف محدد" : "المواعيد" }] : []),
  ];
  const inColumn = (col: string | null) => appts.filter((a) => (col ? a.staffId === col : !a.staffId || !setup.staff.some((s) => s.id === a.staffId)));
  const active = appts.filter((a) => a.status !== "cancelled").length;

  return (
    <>
      <AutoRefresh ms={15000} />
      <div className="inline" style={{ justifyContent: "space-between" }}>
        <div>
          <h1 style={{ margin: 0 }}>المواعيد</h1>
          <p className="mute" style={{ margin: "4px 0 0" }}>{DAYS[weekdayOf(date)]} {dayLabel(date)} · {active ? apptCount(active) : "لا مواعيد"}
            {cancelledCount > 0 && (
              <> · <Link href={`/dashboard/calendar?d=${date}${showCancelled ? "" : "&cancelled=1"}`}>{showCancelled ? "إخفاء الملغاة" : `عرض الملغاة (${cancelledCount})`}</Link></>
            )}</p>
        </div>
        <div className="inline">
          <Link className="btn ghost sm" href={`/dashboard/calendar?d=${addDays(date, -1)}`} aria-label="اليوم السابق">→</Link>
          {date !== today && <Link className="btn ghost sm" href="/dashboard/calendar">اليوم</Link>}
          <Link className="btn ghost sm" href={`/dashboard/calendar?d=${addDays(date, 1)}`} aria-label="اليوم التالي">←</Link>
          <form className="inline" action="/dashboard/calendar">
            <input type="date" name="d" defaultValue={date} aria-label="اذهب إلى تاريخ" style={{ margin: 0, width: "auto" }} />
            <button className="btn ghost sm">اذهب</button>
          </form>
          {can(user.role, "settings:edit") && <Link className="btn ghost sm" href="/dashboard/hours">ساعات العمل</Link>}
        </div>
      </div>

      <nav className="week" aria-label="أيام الأسبوع">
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
          return (
            <section key={col.id ?? "none"} className="card calcol">
              <h2>{col.name}</h2>
              {list.length === 0 && <p className="empty">لا مواعيد.</p>}
              {list.map((a) => {
                const [label, cls] = STATUS[a.status] ?? [a.status, "co"];
                const live = a.status === "pending" || a.status === "confirmed";
                return (
                  <article key={a.id} className={`appt ${a.status}`}>
                    <div className="appt-h">
                      <b dir="ltr">{localTime(a.startsAt, tz)}–{localTime(a.endsAt, tz)}</b>
                      <span className={`st ${cls}`}>{label}</span>
                    </div>
                    <div><b>{a.customer ?? "عميل"}</b>{a.phone && <span className="small mute" dir="ltr" style={{ marginInlineStart: 8 }}>{a.phone}</span>}</div>
                    <div className="small">{a.service ?? "خدمة محذوفة"}{a.source === "agent" && <span className="tag">حجزه الوكيل</span>}</div>
                    {a.notes && <div className="small mute">{a.notes}</div>}
                    {a.reminders.length > 0 && (
                      <div className="small mute">
                        التذكير: {a.reminders.map((r) => `${REM_LABEL[r.template] ?? r.template} ${REM[r.status] ?? r.status}`).join("، ")}
                        {a.reminders.some((r) => r.status === "failed") && <span title={a.reminders.find((r) => r.status === "failed")?.note ?? ""}> ⓘ</span>}
                      </div>
                    )}
                    {a.conversationId && <Link className="small" href={`/dashboard/inbox/${a.conversationId}`}>المحادثة</Link>}
                    {manage && live && (
                      <div className="appt-actions">
                        {a.status === "pending" && <StatusBtn id={a.id} status="confirmed" label="تأكيد" />}
                        <StatusBtn id={a.id} status="completed" label="تم" />
                        <StatusBtn id={a.id} status="no_show" label="لم يحضر" />
                        <StatusBtn id={a.id} status="cancelled" label="إلغاء" danger />
                        <details className="move">
                          <summary>نقل</summary>
                          <ActionForm action={moveAction} submit="نقل الموعد">
                            <input type="hidden" name="id" value={a.id} />
                            <div className="grid2">
                              <label>التاريخ<input type="date" name="date" defaultValue={localDate(a.startsAt, tz)} required /></label>
                              <label>الوقت<input type="time" name="time" defaultValue={localTime(a.startsAt, tz)} required step={300} /></label>
                            </div>
                          </ActionForm>
                        </details>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>

      {manage && (
        <section className="card" style={{ maxWidth: 720 }}>
          <h2>حجز يدوي</h2>
          {setup.services.length === 0 ? <p className="empty">أضف خدمة أولاً من صفحة الخدمات.</p> : (
            <ActionForm action={bookManualAction} submit="احجز">
              <div className="grid2">
                <label>اسم العميل<input id="b-name" name="customerName" required minLength={2} maxLength={80} /></label>
                <label>جوال العميل<span className="hint">لإرسال التذكيرات على واتساب</span><input id="b-phone" name="phone" dir="ltr" inputMode="tel" placeholder="+9665…" /></label>
                <label>الخدمة
                  <select id="b-service" name="serviceId" required>
                    {setup.services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMin} د)</option>)}
                  </select>
                </label>
                {setup.staff.length > 0 && (
                  <label>الموظف
                    <select id="b-staff" name="staffId" defaultValue="any">
                      <option value="any">أي موظف متاح</option>
                      {setup.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                )}
                <label>التاريخ<input id="b-date" name="date" type="date" defaultValue={date} required /></label>
                <label>الوقت<input id="b-time" name="time" type="time" required step={300} /></label>
              </div>
              <label>ملاحظات<input id="b-notes" name="notes" maxLength={500} /></label>
              <p className="hint" style={{ margin: 0 }}>الحجز اليدوي يُسمح خارج ساعات العمل، لكن ليس فوق موعد آخر.</p>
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
