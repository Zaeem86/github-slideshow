/**
 * Calendar subscription link (ICS) for Google Calendar, Apple or Outlook. Read-only; the secret token in the link
 * is the protection (it can be changed in Settings). Text is in the business's language.
 */
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { appointments, businesses, customers, db, services, users } from "@wakeelak/db";
import { toLocale, translator } from "@wakeelak/i18n";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** ICS lines are at most 75 bytes; long ones are folded without splitting a multi-byte character. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, "");
  if (!/^[0-9a-f]{64}$/.test(token)) return new Response("not found", { status: 404 });
  const [b] = await db.select({ id: businesses.id, name: businesses.name, locale: businesses.locale }).from(businesses).where(eq(businesses.calendarToken, token)).limit(1);
  if (!b) return new Response("not found", { status: 404 });
  const t = translator(toLocale(b.locale));

  const now = Date.now();
  const rows = await db.select({
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status, notes: appointments.notes,
    customer: customers.name, phone: customers.phone, service: services.name, staff: users.name,
  }).from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(services, eq(services.id, appointments.serviceId))
    .leftJoin(users, eq(users.id, appointments.staffId))
    .where(and(eq(appointments.businessId, b.id), inArray(appointments.status, ["pending", "confirmed", "completed"]),
      gte(appointments.startsAt, new Date(now - 30 * 86400000)), lt(appointments.startsAt, new Date(now + 180 * 86400000))));

  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wakeelak//Appointments//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(t("ics.name", { name: b.name }))}`, "X-PUBLISHED-TTL:PT15M",
    ...rows.flatMap((a) => [
      "BEGIN:VEVENT",
      `UID:${a.id}@wakeelak`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(a.startsAt)}`,
      `DTEND:${stamp(a.endsAt)}`,
      `SUMMARY:${esc(`${a.service ?? t("ics.appointment")} — ${a.customer ?? t("home.customer")}`)}`,
      `DESCRIPTION:${esc([a.staff && t("ics.with", { name: a.staff }), a.phone && t("ics.phone", { phone: a.phone }), a.notes].filter(Boolean).join("\n"))}`,
      `STATUS:${a.status === "pending" ? "TENTATIVE" : "CONFIRMED"}`,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300", "Content-Disposition": "inline; filename=wakeelak.ics" },
  });
}
