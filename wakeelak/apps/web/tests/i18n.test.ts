import { describe, expect, it } from "vitest";
import { dirOf, format, fromAcceptLanguage, LOCALES, MESSAGES, money, translateMsg, translator, msg, weekOrder, type MessageKey } from "@wakeelak/i18n";
import { invoiceReminderText, reminderText, templateBodies } from "@wakeelak/channels";

const vars = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

describe("الترجمات", () => {
  it.each(LOCALES)("%s: كل نص فيه نفس المتغيرات التي في النص الإنجليزي، وصيغ الجمع سليمة", (loc) => {
    const bad: string[] = [];
    for (const [key, en] of Object.entries(MESSAGES.en)) {
      const s = MESSAGES[loc][key as MessageKey];
      if (!s?.trim()) { bad.push(`${key}: empty`); continue; }
      if (vars(s).join() !== vars(en).join()) bad.push(`${key}: {${vars(s)}} ≠ {${vars(en)}}`);
      if (en.includes("|other:") && !s.includes("other:")) bad.push(`${key}: plural forms missing`);
    }
    expect(bad).toEqual([]);
  });

  it("الجمع والمتغيرات والرسائل المشفرة", () => {
    expect(format("fi", "one:{count} lasku|other:{count} laskua", { count: 1 })).toBe("1 lasku");
    expect(format("fi", "one:{count} lasku|other:{count} laskua", { count: 3 })).toBe("3 laskua");
    const encoded = msg("v.hoursEqual", { day: "@day.1" });
    expect(translateMsg(translator("fi"), encoded)).toBe("Avaus- ja sulkemisaika ovat samat (maanantai)");
    expect(translateMsg(translator("sv"), encoded)).toBe("Öppnings- och stängningstiden är samma på måndag");
    expect(translateMsg(translator("en"), "plain text")).toBe("plain text");
  });

  it("اللغة من المتصفح، والاتجاه، وبداية الأسبوع، والعملة", () => {
    expect(fromAcceptLanguage("sv-FI,sv;q=0.9,en;q=0.8")).toBe("sv");
    expect(fromAcceptLanguage("de-DE,de;q=0.9")).toBe("fi"); // unsupported: default Finnish
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("fi")).toBe("ltr");
    expect(weekOrder("fi")[0]).toBe(1);
    expect(weekOrder("ar")[0]).toBe(0);
    expect(money("fi", 120050, "EUR").replace(/\s/g, " ")).toBe("1 200,50 €");
  });
});

describe("قوالب التذكير بكل لغة", () => {
  it("فنلندي: المتغيرات بترتيب ظهورها في النص الفنلندي", () => {
    const r = reminderText("appointment_24h", { name: "Noora", service: "Hiustenleikkaus", business: "Kampaamo Kosketus", date: "2030-01-09", time: "19:00" }, "fi");
    expect(r.params).toEqual(["Noora", "Hiustenleikkaus", "Kampaamo Kosketus", "keskiviikko 9. tammikuuta", "19.00"]);
    expect(r.text).toBe("Hei Noora, muistutus varatusta ajastasi: Hiustenleikkaus, Kampaamo Kosketus, keskiviikko 9. tammikuuta klo 19.00. Jos haluat perua tai siirtää ajan, vastaa tähän viestiin.");
    const inv = invoiceReminderText("invoice_due", { name: "Noora", number: "1042", amount: "340,00 €", due: "x", business: "Kosketus", link: "https://a.test/i/x" }, "fi")!;
    expect(inv.params).toEqual(["Noora", "Kosketus", "1042", "340,00 €", "https://a.test/i/x"]);
  });
  it("نصوص القوالب لـ Meta مرقّمة لكل لغة", () => {
    expect(templateBodies("fi").appointment_2h).toBe("Hei {{1}}, aikasi tänään klo {{2}}: {{3}}, {{4}}. Nähdään pian!");
    expect(templateBodies("sv").invoice_due).toBe("God morgon {{1}}, faktura {{2}} från {{3}} på {{4}} förfaller i dag. Betala här: {{5}} Tack!");
    // Meta rejects a template that starts or ends with a variable
    for (const loc of LOCALES) for (const [name, body] of Object.entries(templateBodies(loc))) expect(body, `${loc} ${name}`).not.toMatch(/^\s*\{\{|\}\}\s*$/);
    for (const loc of LOCALES) expect(Object.keys(templateBodies(loc))).toHaveLength(7);
  });
});
