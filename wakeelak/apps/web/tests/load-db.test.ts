/** Many replies at the same moment (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.TEST_DATABASE_URL)("many replies at once", () => {
  let dbm: typeof import("@wakeelak/db");
  let agent: typeof import("@wakeelak/agent");
  let accounts: typeof import("@/lib/data/accounts");
  let widget: typeof import("@/lib/data/widget");

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    accounts = await import("@/lib/data/accounts");
    widget = await import("@/lib/data/widget");
  });

  // a model that takes a moment, so that every reply is under way at the same time
  const client = { beta: { messages: { create: async () => {
    await new Promise((r) => setTimeout(r, 200));
    return { content: [{ type: "text", text: "أهلاً" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
  } } } } as unknown as Anthropic;

  it("never runs out of database connections, however many run together", async () => {
    const { businessId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Salon", timezone: "Europe/Helsinki", ownerName: "Liisa", email: `${randomUUID()}@t.local`, password: "12345678", locale: "en" });
    const saved = [];
    for (let i = 0; i < 25; i++) saved.push(await widget.addVisitorMessage(businessId, randomUUID(), "hello"));
    const done = await Promise.all(saved.map((m) => agent.processConversation(client, m.conversationId)));
    expect(done.map((r) => r.status)).toEqual(Array(25).fill("replied"));
  }, 30_000);
});
