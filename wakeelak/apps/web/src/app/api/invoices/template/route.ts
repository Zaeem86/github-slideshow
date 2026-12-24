import { getT } from "@/lib/i18n";
import { csvResponse, csvStyle } from "@/lib/csv";

/** The import template, with headers and example rows in the user's language. */
export async function GET() {
  const { t, locale } = await getT();
  const { sep, dec } = csvStyle(locale);
  return csvResponse([
    [t("csv.number"), t("csv.name"), t("csv.phone"), t("csv.amount"), t("csv.due"), t("csv.description"), t("csv.payUrl")],
    ["1050", t("csv.example1Name"), "358401234567", "850", "2026-12-31", t("csv.example1Desc"), ""],
    ["", t("csv.example2Name"), "+358 50 111 2222", `320${dec}50`, "15.01.2027", t("csv.example2Desc"), "https://pay.example.com/abc"],
  ], sep, "wakeelak-invoices-template.csv");
}
