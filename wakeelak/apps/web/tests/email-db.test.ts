/**
 * The connected mailbox: sign-in, reading, sorting, replies and approval, trash and owner notices.
 * Runs against a local stand-in for Google (needs TEST_DATABASE_URL).
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Mail } from "@wakeelak/channels";
// @ts-expect-error plain JavaScript helper
import { createFakeCalendar } from "../../../scripts/fake-calendar-server.mjs";
import { fakeClaude, text, tool } from "./fake-claude";

describe.skipIf(!process.env.TEST_DATABASE_URL)("email assistant", () => {
  let ch: typeof import("@wakeelak/channels");
  let agent: typeof import("@wakeelak/agent");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  const google = createFakeCalendar();

  beforeAll(async () => {
    await new Promise<void>((r) => google.server.listen(0, r));
    Object.assign(process.env, {
      GOOGLE_URL: `http://127.0.0.1:${(google.server.address() as AddressInfo).port}`, GOOGLE_CLIENT_ID: "fake", GOOGLE_CLIENT_SECRET: "fake",
      GMAIL_SIGN_IN: "1", ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || randomBytes(32).toString("base64"),
    });
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    ch = await import("@wakeelak/channels");
    agent = await import("@wakeelak/agent");
    accounts = await import("@/lib/data/accounts");
  });
  afterAll(() => void google.server.close());

  const REDIRECT = "http://localhost:3000/api/oauth/gmail/callback";

  /** A business that signed in to its Gmail. */
  async function shop() {
    const address = `shop-${randomUUID().slice(0, 8)}@gmail.test`;
    const owner = `${randomUUID()}@t.local`;
    const { businessId, userId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email: owner, password: "12345678", locale: "en" });
    google.state.account = address;
    const signIn = await fetch(ch.gmailSignInUrl(userId, REDIRECT), { redirect: "manual" });
    const q = new URL(signIn.headers.get("location")!).searchParams;
    expect(await ch.connectGmail({ code: q.get("code")!, state: q.get("state")!, userId, redirectUri: REDIRECT })).toEqual({ ok: true });
    return { businessId, userId, owner, address };
  }

  let clock = 0;
  const deliver = (address: string, m: { from: string; subject: string; body: string; headers?: string[] }, at = Date.now() + clock++) =>
    google.addMail(address, [`From: ${m.from}`, `To: ${address}`, `Subject: ${m.subject}`, `Message-ID: <${randomUUID()}@mail.test>`, ...(m.headers ?? []), "Content-Type: text/plain; charset=utf-8", "", m.body].join("\r\n"), at);

  /** Sorts by a word in the email, and answers it. */
  const claude = () => fakeClaude((req) => {
    const last = JSON.stringify(req.messages);
    if (req.output_config?.format) {
      const category = /SPAM/.test(last) ? "spam" : /supplier/.test(last) ? "personal" : "customer";
      return text(JSON.stringify({ category, summary: `summary: ${category}` }));
    }
    return text("Hello, we are open at 9. Salon");
  });

  /** One run of the worker for this business: sync, then answer whatever a customer sent. */
  async function run(businessId: string, client: ReturnType<typeof claude>["client"]) {
    const account = (await ch.getEmailAccount(businessId))!;
    const replies: Awaited<ReturnType<typeof agent.processConversation>>[] = [];
    const found: string[] = [];
    const status = await ch.syncEmailAccount(client, account, async (id) => void found.push(id));
    for (const id of found) replies.push(await agent.processConversation(client, id));
    return { status, conversations: found, replies };
  }

  const rows = (businessId: string) => dbm.db.select().from(dbm.emails).where(orm.eq(dbm.emails.businessId, businessId)).orderBy(dbm.emails.receivedAt);

  it("signs in once, stores the keys encrypted, and refuses another member's state", async () => {
    const s = await shop();
    const a = (await ch.getEmailAccount(s.businessId))!;
    expect(a).toMatchObject({ provider: "gmail", address: s.address, status: "ok", autoReply: false, notify: "all" });
    expect(a.secret).not.toContain(s.address);
    const url = new URL(ch.gmailSignInUrl(s.userId, REDIRECT));
    expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/gmail.modify");
    expect(await ch.connectGmail({ code: "x", state: url.searchParams.get("state")!, userId: randomUUID(), redirectUri: REDIRECT })).toEqual({ ok: false, why: "state" });
  });

  it("lists new mail, drafts a reply to a customer only, and sends it when approved", async () => {
    const s = await shop();
    deliver(s.address, { from: "Old <old@x.test>", subject: "before", body: "old" }, Date.now() - 3_600_000);
    deliver(s.address, { from: "Matti <matti@x.test>", subject: "Opening hours", body: "When are you open?\n\nOn Mon, someone wrote:\n> quoted" });
    deliver(s.address, { from: "promo@ads.test", subject: "Offer", body: "SPAM SPAM" });
    deliver(s.address, { from: "News <news@list.test>", subject: "Weekly", body: "news", headers: ["List-Unsubscribe: <mailto:u@list.test>"] });
    deliver(s.address, { from: "Bot <no-reply@bank.test>", subject: "Receipt", body: "receipt" });
    const c = claude();
    const r = await run(s.businessId, c.client);
    expect(r.status).toBe("ok");
    expect((await rows(s.businessId)).map((e) => [e.fromAddress, e.category])).toEqual([
      ["matti@x.test", "customer"], ["promo@ads.test", "spam"], ["news@list.test", "newsletter"], ["no-reply@bank.test", "other"],
    ]);
    expect(r.replies.map((x) => x.status)).toEqual(["drafted"]);
    // machine mail never reaches the model
    expect(c.requests.filter((q) => q.output_config?.format)).toHaveLength(2);
    // sorting gets no tools, and the reply is told it writes an email
    expect(c.requests[0].tools).toBeUndefined();
    expect(JSON.stringify(c.requests.at(-1)!.system)).toContain("This conversation is by email");
    expect(google.mailbox(s.address).sent).toHaveLength(0);

    const [first] = await rows(s.businessId);
    expect(first.body).toBe("When are you open?");
    const [draft] = await dbm.db.select().from(dbm.replyDrafts).where(orm.eq(dbm.replyDrafts.conversationId, first.conversationId!));
    const approved = await agent.approveDraft(s.businessId, draft.id, draft.body);
    expect(approved).toMatchObject({ ok: true });
    const id = (approved as { messageId: string }).messageId;
    expect(await ch.deliverMessage(id, {} as never)).toBe("sent");
    const [sent] = google.mailbox(s.address).sent;
    expect(sent.raw).toContain("To: matti@x.test");
    expect(sent.raw).toContain("Subject: Re: Opening hours");
    expect(sent.raw).toContain(`In-Reply-To: ${first.messageId}`);
    expect(sent.threadId).toBeTruthy();
    expect(await ch.deliverMessage(id, {} as never)).toBe("already");
    expect((await run(s.businessId, claude().client)).conversations).toEqual([]);
    expect(await rows(s.businessId)).toHaveLength(4);
  });

  it("replies by itself only when the owner allows it, never to a redirected reply, three times a day", async () => {
    const s = await shop();
    await ch.setEmailSettings(s.businessId, { autoReply: true, notify: "off" });
    const statuses: string[] = [];
    for (let i = 0; i < 4; i++) {
      deliver(s.address, { from: "Matti <matti@x.test>", subject: `Q${i}`, body: "When are you open?" });
      statuses.push(...(await run(s.businessId, claude().client)).replies.map((r) => r.status));
    }
    expect(statuses).toEqual(["replied", "replied", "replied", "drafted"]);
    deliver(s.address, { from: "Form <forms@web.test>", subject: "Contact form", body: "Do you have time?", headers: ["Reply-To: victim@else.test"] });
    expect((await run(s.businessId, claude().client)).replies.map((r) => r.status)).toEqual(["drafted"]);
  });

  it("holds calendar changes asked for by email even with automatic replies", async () => {
    const s = await shop();
    await ch.setEmailSettings(s.businessId, { autoReply: true, notify: "off" });
    await dbm.db.insert(dbm.services).values({ businessId: s.businessId, name: "Cut", durationMin: 30, priceMinor: 2000 });
    for (let weekday = 0; weekday < 7; weekday++) await dbm.db.insert(dbm.businessHours).values({ businessId: s.businessId, weekday, opens: "00:00", closes: "23:59" });
    deliver(s.address, { from: "Matti <matti@x.test>", subject: "Booking", body: "Book me in" });
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    let step = 0;
    const c = fakeClaude((req) => {
      if (req.output_config?.format) return text(JSON.stringify({ category: "customer", summary: "wants a time" }));
      return step++ === 0 ? tool("book_appointment", { service: "Cut", date: day, time: "12:00", customer_name: "Matti" }) : text("I have noted your request.");
    });
    expect((await run(s.businessId, c.client)).replies.map((r) => r.status)).toEqual(["drafted"]);
    expect(await dbm.db.select().from(dbm.appointments).where(orm.eq(dbm.appointments.businessId, s.businessId))).toHaveLength(0);
  });

  it("moves unwanted mail to the trash, and can be asked to answer a personal one", async () => {
    const s = await shop();
    deliver(s.address, { from: "promo@ads.test", subject: "Offer", body: "SPAM" });
    deliver(s.address, { from: "Sam <sam@supply.test>", subject: "Order", body: "your supplier here" });
    await run(s.businessId, claude().client);
    const [spam, personal] = await rows(s.businessId);
    const other = await shop();
    expect(await ch.trashEmails(other.businessId, [spam.id])).toBe(0);
    expect(await ch.trashEmails(s.businessId, [spam.id])).toBe(1);
    expect(google.mailbox(s.address).trash).toHaveLength(1);
    expect(google.mailbox(s.address).inbox).toHaveLength(1);
    expect((await rows(s.businessId))[0].trashedAt).toBeInstanceOf(Date);

    expect(await ch.assistEmail(other.businessId, personal.id)).toBeNull();
    const conversation = (await ch.assistEmail(s.businessId, personal.id))!;
    expect((await agent.processConversation(claude().client, conversation)).status).toBe("drafted");
  });

  it("tells the owner what arrived, without spam, at most every ten minutes", async () => {
    const s = await shop();
    const sent: Mail[] = [];
    const send = async (m: Mail) => void sent.push(m);
    deliver(s.address, { from: "Matti <matti@x.test>", subject: "<b>Hi</b>", body: "When are you open?" });
    deliver(s.address, { from: "promo@ads.test", subject: "Offer", body: "SPAM" });
    await run(s.businessId, claude().client);
    const accountId = (await ch.getEmailAccount(s.businessId))!.id;
    const now = new Date();
    expect(await ch.notifyNewEmail(accountId, now, send)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: s.owner, subject: "Salon: a new email" });
    expect(sent[0].text).toContain("summary: customer");
    expect(sent[0].text).toContain("waiting for your approval");
    expect(sent[0].text).not.toContain("promo@ads.test");
    expect(sent[0].html).toContain("&lt;b&gt;Hi");
    expect(await ch.notifyNewEmail(accountId, now, send)).toBe(false);

    // the notice itself, arriving in the connected mailbox, is not mail to announce
    deliver(s.address, { from: "Wakeelak <alerts@platform.test>", subject: "Salon: a new email", body: "x", headers: ["X-Wakeelak-Notice: 1"] });
    deliver(s.address, { from: "Sam <sam@supply.test>", subject: "Order", body: "your supplier here" });
    await run(s.businessId, claude().client);
    expect(await ch.notifyNewEmail(accountId, new Date(now.getTime() + 60_000), send)).toBe(false);
    expect(await ch.notifyNewEmail(accountId, new Date(now.getTime() + 11 * 60_000), send)).toBe(true);
    expect(sent).toHaveLength(2);
  });

  it("asks to connect again when access is withdrawn, and forgets everything on disconnect", async () => {
    const s = await shop();
    deliver(s.address, { from: "Matti <matti@x.test>", subject: "Hi", body: "When are you open?" });
    await run(s.businessId, claude().client);
    google.state.revoked.add(`google:${s.address}`);
    expect((await run(s.businessId, claude().client)).status).toBe("reconnect");
    expect((await ch.getEmailAccount(s.businessId))!.status).toBe("reconnect");
    await ch.disconnectEmail(s.businessId);
    expect(await ch.getEmailAccount(s.businessId)).toBeNull();
    expect(await rows(s.businessId)).toHaveLength(0);
  });

  it("leaves the Google permission in place while the same account's calendar is synced", async () => {
    const s = await shop();
    await dbm.db.insert(dbm.calendarConnections).values({ businessId: s.businessId, userId: s.userId, provider: "google", account: s.address, refreshToken: "x" });
    await ch.disconnectEmail(s.businessId);
    expect(google.state.revoked.has(`google:${s.address}`)).toBe(false);
    const alone = await shop();
    await ch.disconnectEmail(alone.businessId);
    expect(google.state.revoked.has(`google:${alone.address}`)).toBe(true);
  });

  it("reads nothing on a plan without the email assistant", async () => {
    const s = await shop();
    await dbm.db.update(dbm.businesses).set({ plan: "starter", subscriptionStatus: "active" }).where(orm.eq(dbm.businesses.id, s.businessId));
    deliver(s.address, { from: "Matti <matti@x.test>", subject: "Hi", body: "When are you open?" });
    expect((await run(s.businessId, claude().client)).status).toBe("paused");
    expect(await rows(s.businessId)).toHaveLength(0);
  });
});
