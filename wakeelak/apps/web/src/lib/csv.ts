import type { Locale } from "@wakeelak/i18n";

/** Excel in Finland/Sweden (and most of Europe) expects ";" between columns and a decimal comma. */
export const csvStyle = (l: Locale) => (l === "fi" || l === "sv" ? { sep: ";", dec: "," } : { sep: ",", dec: "." });

/** Free text (name, description, number) is guarded against running as an Excel formula (=, +, -, @). */
export const csvText = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export const csvCell = (v: string, sep: string) => (v.includes(sep) || /["\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** UTF-8 with BOM so Excel shows ä, ö, å and Arabic correctly. */
export function csvResponse(rows: string[][], sep: string, filename: string) {
  const body = rows.map((r) => r.map((c) => csvCell(c, sep)).join(sep)).join("\r\n");
  return new Response("\uFEFF" + body + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}
