import { LOCALES, translator } from "@wakeelak/i18n";
import { describe, expect, it } from "vitest";
import { LEGAL_DOCS, legalVars } from "@/lib/legal";

const keysOf = (doc: keyof typeof LEGAL_DOCS) =>
  [LEGAL_DOCS[doc].title, ...LEGAL_DOCS[doc].sections.flatMap((s) => [...(s.h ? [s.h] : []), ...s.blocks.flatMap((b) => (typeof b === "string" ? [b] : b.ul))])];

describe("legal pages", () => {
  it("shows missing provider details as visible gaps, never invented values", () => {
    const { vars, missing } = legalVars({ LEGAL_OPERATOR: "Wakeelak Oy", LEGAL_EMAIL: "  " });
    expect(vars.operator).toBe("Wakeelak Oy");
    expect(vars.email).toBe("[LEGAL_EMAIL]");
    expect(missing).toEqual(["LEGAL_BUSINESS_ID", "LEGAL_ADDRESS", "LEGAL_EMAIL", "LEGAL_HOST", "LEGAL_MAILER"]);
  });

  it("fills every placeholder in every language", () => {
    const { vars } = legalVars({ LEGAL_OPERATOR: "O", LEGAL_BUSINESS_ID: "1234567-8", LEGAL_ADDRESS: "A", LEGAL_EMAIL: "e@x.fi", LEGAL_HOST: "H", LEGAL_MAILER: "M" });
    for (const locale of LOCALES) {
      const t = translator(locale);
      for (const doc of ["privacy", "terms", "cookies"] as const) {
        for (const key of keysOf(doc)) {
          const text = t(key, { ...vars, date: "1.1.2027" });
          expect(text, `${locale} ${key}`).not.toMatch(/\{\w+\}|\[LEGAL_/);
          expect(text.length, `${locale} ${key}`).toBeGreaterThan(2);
        }
      }
    }
  });

  it("names the opt-out word that actually works in each language", () => {
    expect(translator("fi")("pp.rights.p1")).toContain("LOPETA");
    expect(translator("sv")("pp.rights.p1")).toContain("STOPPA");
    expect(translator("en")("pp.rights.p1")).toContain("STOP");
  });
});
