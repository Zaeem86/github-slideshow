/** Voice typing, composing from what was said, and new mail from the business (needs TEST_DATABASE_URL). */
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript helper
import { createFakeCalendar } from "../../../scripts/fake-calendar-server.mjs";
import { fakeClaude, text } from "./fake-claude";

describe.skipIf(!process.env.TEST_DATABASE_URL)("voice writing", () => {
  let ch: typeof import("@wakeelak/channels");
  let agent: typeof import("@wakeelak/agent");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  let voice: typeof import("@/lib/data/voice");
  const google = createFakeCalendar();
  const heard: { auth: string | undefined; type: string | undefined; body: string }[] = [];
  const stt = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    heard.push({ auth: req.headers.authorization, type: req.url, body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ text: " مرحبا يا سامي " }));
  });
  const listen = (s: { listen: (p: number, cb: () => void) => unknown; address: () => unknown }) =>
    new Promise<number>((r) => s.listen(0, () => r((s.address() as AddressInfo).port)));

  beforeAll(async () => {
    Object.assign(process.env, {
      GOOGLE_URL: `http://127.0.0.1:${await listen(google.server)}`, GOOGLE_CLIENT_ID: "fake", GOOGLE_CLIENT_SECRET: "fake", GMAIL_SIGN_IN: "1",
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || randomBytes(32).toString("base64"),
      STT_URL: `http://127.0.0.1:${await listen(stt)}/v1/`, STT_API_KEY: "k",
    });
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    ch = await import("@wakeelak/channels");
    agent = await import("@wakeelak/agent");
    accounts = await import("@/lib/data/accounts");
    voice = await import("@/lib/data/voice");
  });
  afterAll(() => {
    google.server.close();
    stt.close();
    delete process.env.STT_URL;
    delete process.env.STT_API_KEY;
  });

  async function shop() {
    const address = `shop-${randomUUID().slice(0, 8)}@gmail.test`;
    const { businessId, userId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email: `${randomUUID()}@t.local`, password: "12345678", locale: "en" });
    google.state.account = address;
    const signIn = await fetch(ch.gmailSignInUrl(userId, "http://localhost:3000/api/oauth/gmail/callback"), { redirect: "manual" });
    const q = new URL(signIn.headers.get("location")!).searchParams;
    await ch.connectGmail({ code: q.get("code")!, state: q.get("state")!, userId, redirectUri: "http://localhost:3000/api/oauth/gmail/callback" });
    return { businessId, userId, address };
  }

  it("sends the recording to the transcription service with its language", async () => {
    expect(ch.speechConfigured()).toBe(true);
    expect(await ch.transcribe(new Blob(["x"], { type: "audio/mp4" }), "ar")).toBe("مرحبا يا سامي");
    const last = heard.at(-1)!;
    expect(last).toMatchObject({ auth: "Bearer k", type: "/v1/audio/transcriptions" });
    expect(last.body).toContain('filename="speech.m4a"');
    expect(last.body).toContain("whisper-1");
    expect(last.body).toMatch(/name="language"\r\n\r\nar/);
  });

  it("writes from the owner's words, with no tools and in the chosen language", async () => {
    const c = fakeClaude([text(JSON.stringify({ recipient: "Sami", subject: "New\ntime", body: "Hei Sami" }))]);
    const r = await agent.composeMessage(c.client, { business: { name: "Salon", type: "Kampaamo" }, kind: "email", instruction: "tell Sami", language: "fi", today: "Thursday" });
    expect(r.draft).toEqual({ recipient: "Sami", subject: "New time", body: "Hei Sami" });
    expect(c.requests[0].tools).toBeUndefined();
    expect(c.requests[0].system).toContain("Write in Finnish");
    const bad = fakeClaude([text("not json")]);
    expect((await agent.composeMessage(bad.client, { business: { name: "S", type: "t" }, kind: "message", instruction: "x y", language: "en", today: "" })).draft).toBeNull();
  });

  it("finds a customer only when one name fits", async () => {
    const s = await shop();
    await dbm.db.insert(dbm.customers).values([
      { businessId: s.businessId, name: "Sami Virtanen", email: "sami@x.fi" },
      { businessId: s.businessId, name: "Anna One", email: "a1@x.fi" },
      { businessId: s.businessId, name: "Anna Two", email: "a2@x.fi" },
    ]);
    expect(await voice.matchCustomer(s.businessId, "sami")).toMatchObject({ email: "sami@x.fi" });
    expect(await voice.matchCustomer(s.businessId, "Anna")).toBeNull();
    expect(await voice.matchCustomer(s.businessId, "%%")).toBeNull();
  });

  it("sends a new email, keeps it as a conversation, and the answer and later replies stay in it", async () => {
    const s = await shop();
    const conversation = (await ch.sendNewEmail(s.businessId, { to: "Sami@X.test", subject: "New\r\nBcc: z@z.test", body: "See you Thursday" }))!;
    const [sent] = google.mailbox(s.address).sent;
    expect(sent.raw).toContain("To: sami@x.test");
    expect(sent.raw).toContain("Subject: New Bcc: z@z.test");
    expect(sent.raw).not.toMatch(/^Bcc:/m);

    // a reply from the inbox before any answer arrived
    const [reply] = await dbm.db.insert(dbm.messages).values({ businessId: s.businessId, conversationId: conversation, role: "staff", body: "One more thing" }).returning();
    expect(await ch.deliverMessage(reply.id, {} as never)).toBe("sent");
    expect(google.mailbox(s.address).sent[1].raw).toContain("Subject: Salon");

    google.addMail(s.address, ["From: Sami <sami@x.test>", "Subject: Re: New", "Content-Type: text/plain", "", "Fine"].join("\r\n"), Date.now());
    const c = fakeClaude((req) => text(req.output_config?.format ? JSON.stringify({ category: "customer", summary: "ok" }) : "Great"));
    const found: string[] = [];
    await ch.syncEmailAccount(c.client, (await ch.getEmailAccount(s.businessId))!, async (id) => void found.push(id));
    expect(found).toEqual([conversation]);
  });

  it("sends nothing without a mailbox", async () => {
    const s = await shop();
    await ch.disconnectEmail(s.businessId);
    expect(await ch.sendNewEmail(s.businessId, { to: "a@b.fi", subject: "x", body: "y" })).toBeNull();
    expect(await dbm.db.select().from(dbm.customers).where(orm.eq(dbm.customers.businessId, s.businessId))).toHaveLength(0);
  });
});
