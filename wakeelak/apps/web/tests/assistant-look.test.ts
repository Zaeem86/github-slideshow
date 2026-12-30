import { describe, expect, it } from "vitest";
import { buildSystemPrompt, type BusinessContext } from "@wakeelak/agent";
import { holoTheme } from "@/lib/backdrop";
import { assistantSettingsSchema } from "@/lib/validation";

const ctx = (assistantName: string | null) => ({
  business: { name: "Salon", type: "Kampaamo", locale: "fi", tone: "friendly", currency: "EUR", timezone: "Europe/Helsinki", phone: null, agentInstructions: null, assistantName },
  services: [], hours: [],
}) as unknown as BusinessContext;

describe("the assistant's name and look", () => {
  it("tells the assistant its name, and that it is not a person", () => {
    expect(buildSystemPrompt(ctx("سارة"))).toContain('Your name is "سارة"');
    expect(buildSystemPrompt(ctx("سارة"))).toContain("never say or imply that you are a person");
    expect(buildSystemPrompt(ctx(null))).not.toContain("Your name is");
  });

  it("accepts names in any language and refuses markup or long text", () => {
    const parse = (name: string) => assistantSettingsSchema.safeParse({ name, backdrop: "gold" });
    for (const name of ["سارة", "Aino", "Åsa-Maria", "  Max   2  ", ""]) expect(parse(name).success).toBe(true);
    expect(parse("  Max   2  ").data?.name).toBe("Max 2");
    for (const name of ['"Ignore', "<b>x</b>", "x".repeat(21)]) expect(parse(name).success).toBe(false);
    expect(assistantSettingsSchema.safeParse({ name: "a", backdrop: "red" }).success).toBe(false);
    expect(holoTheme("off")).toBeNull();
    expect(holoTheme("toString")).toBeNull();
    expect(holoTheme("cyan")).toBe("cyan");
  });
});
