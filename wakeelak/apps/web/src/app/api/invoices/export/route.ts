import { localDate } from "@wakeelak/agent";
import type { MessageKey } from "@wakeelak/i18n";
import { getCurrentUser } from "@/lib/auth";
import { csvResponse, csvStyle, csvText } from "@/lib/csv";
import { exportInvoices } from "@/lib/data/invoices";
import { getT } from "@/lib/i18n";
import { can } from "@/lib/permissions";

const STATUS: Record<string, MessageKey> = { draft: "inv.draft", open: "invState.open", payment_claimed: "invState.claimed", paid: "invState.paid", void: "invState.void" };

/** Exports every invoice as a CSV that opens in Excel in the user's language. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.support || !can(user.role, "invoices:manage")) return new Response("forbidden", { status: 403 });
  const { t, locale } = await getT();
  const { sep, dec } = csvStyle(locale);
  const tz = user.business.timezone;
  const rows = await exportInvoices(user.business.id);
  return csvResponse([
    [t("csv.number"), t("csv.name"), t("csv.phone"), t("csv.amount"), t("csv.due"), t("csv.status"), t("csv.paidAt"), t("csv.description")],
    ...rows.map((r) => [csvText(r.number), csvText(r.customer ?? ""), r.phone ?? "", (r.amountMinor / 100).toFixed(2).replace(".", dec), localDate(r.dueDate, tz), STATUS[r.status] ? t(STATUS[r.status]) : r.status, r.paidAt ? localDate(r.paidAt, tz) : "", csvText(r.description ?? "")]),
  ], sep, `invoices-${localDate(new Date(), tz)}.csv`);
}
