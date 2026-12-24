import { describe, expect, it } from "vitest";
import { ERR_SEP, mapInvoiceRows, parseAmount, parseCsv, parseDate, parsePhone } from "@wakeelak/agent";
import { translateMsg, translator } from "@wakeelak/i18n";

describe("قراءة CSV", () => {
  it("علامات الاقتباس والفواصل داخل الخلايا وBOM وأسطر Windows", () => {
    expect(parseCsv('\uFEFFa,b,c\r\n1,"x, y","قال ""مرحبا"""\r\n\r\n')).toEqual([["a", "b", "c"], ["1", "x, y", 'قال "مرحبا"']]);
  });
  it("الفاصلة المنقوطة (Excel بإعدادات عربية/أوروبية)", () => {
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("سطر جديد داخل خلية بين علامتي اقتباس", () => {
    expect(parseCsv('a,b\n"سطر1\nسطر2",2')).toEqual([["a", "b"], ["سطر1\nسطر2", "2"]]);
  });
});

describe("المبالغ والتواريخ والجوال", () => {
  it.each([
    ["850", 85000], ["1,200.50", 120050], ["١٬٢٠٠٫٥", 120050], ["1200 ر.س", 120000], ["SAR 99.9", 9990], ["1.200,50", 120050], ["12,5", 1250],
  ])("المبلغ %s", (raw, v) => expect(parseAmount(raw)).toBe(v));
  it("مبالغ مرفوضة", () => {
    for (const raw of ["", "abc", "0", "-5", "1.2.3"]) expect(parseAmount(raw)).toBeNull();
  });
  it.each([
    ["2026-12-31", "2026-12-31"], ["2026/1/5", "2026-01-05"], ["31/12/2026", "2026-12-31"], ["5-1-2027", "2027-01-05"], ["٣١/١٢/٢٠٢٦", "2026-12-31"], ["46022", "2025-12-31"],
  ])("التاريخ %s", (raw, v) => expect(parseDate(raw)).toBe(v));
  it("تواريخ مرفوضة", () => {
    for (const raw of ["31/02/2026", "غداً", "2026-13-01", ""]) expect(parseDate(raw)).toBeNull();
  });
  it("الجوال", () => {
    expect(parsePhone("966501234567")).toEqual({ phone: "+966501234567" }); // Excel يحذف +
    expect(parsePhone("+966 50 123 4567")).toEqual({ phone: "+966501234567" });
    expect(parsePhone("00966501234567")).toEqual({ phone: "+966501234567" });
    expect(parsePhone("")).toEqual({ phone: null });
    expect(parsePhone("0501234567")).toHaveProperty("error");
    expect(parsePhone("12ab")).toHaveProperty("error");
  });
});

describe("تحويل الجدول إلى فواتير", () => {
  it("جدول من Excel فنلندي: عناوين فنلندية وفاصلة منقوطة وفاصلة عشرية وتاريخ بالنقاط", () => {
    const r = mapInvoiceRows(parseCsv("Laskun numero;Asiakas;Puhelin;Summa;Eräpäivä\n2001;Rakennus Oy;+358 40 123 4567;1 200,50;31.12.2026"));
    expect(r.missingColumns).toEqual([]);
    expect(r.rows[0]).toMatchObject({ number: "2001", name: "Rakennus Oy", phone: "+358401234567", amountMinor: 120050, dueDate: "2026-12-31" });
  });
  it("عناوين سويدية", () => {
    const r = mapInvoiceRows(parseCsv("Kund,Belopp,Förfallodag\nCafé Hörnan,99.90,2027-01-15"));
    expect(r.rows[0]).toMatchObject({ name: "Café Hörnan", amountMinor: 9990, dueDate: "2027-01-15" });
  });
  it("عناوين عربية أو إنجليزية، وأخطاء لكل سطر برقمه", () => {
    const table = parseCsv([
      "Invoice Number,Customer,Phone,Amount,Due Date,Notes",
      "1050,خالد,966501234567,850,2026-12-31,صيانة",
      ",سارة,,320.50,15/01/2027,",
      "1051,م,0501234567,abc,غداً,",
      "1050,مكرر,,10,2026-12-31,",
    ].join("\n"));
    const r = mapInvoiceRows(table);
    expect(r.missingColumns).toEqual([]);
    expect(r.rows).toEqual([
      { line: 2, number: "1050", name: "خالد", phone: "+966501234567", amountMinor: 85000, dueDate: "2026-12-31", description: "صيانة", payUrl: null },
      { line: 3, number: null, name: "سارة", phone: null, amountMinor: 32050, dueDate: "2027-01-15", description: null, payUrl: null },
    ]);
    expect(r.errors.map((e) => e.line)).toEqual([4, 5]);
    expect(r.errors[0].reason).toContain("csv.noName");
    expect(r.errors[0].reason).toContain("v.amountInvalid");
    expect(r.errors[0].reason).toContain("csv.needCountryCode");
    expect(r.errors[1].reason).toContain("csv.duplicate");
    const ar = translator("ar");
    expect(r.errors[0].reason.split(ERR_SEP).map((m) => translateMsg(ar, m)).join(" ")).toContain("رمز الدولة");
  });
  it("يذكر الأعمدة الناقصة", () => {
    expect(mapInvoiceRows(parseCsv("الاسم,الجوال\nخالد,9665")).missingColumns).toEqual(["amount", "due"]);
  });
  it("رابط الدفع يجب أن يكون https", () => {
    const r = mapInvoiceRows(parseCsv("اسم العميل,المبلغ,تاريخ الاستحقاق,رابط الدفع\nخالد,10,2026-12-31,http://evil.test\nسعد,10,2026-12-31,https://pay.test/x"));
    expect(r.errors[0].reason).toContain("v.payUrl");
    expect(r.rows[0].payUrl).toBe("https://pay.test/x");
  });
});
