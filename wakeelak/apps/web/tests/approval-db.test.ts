/** Approval mode, against the database (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Mail } from "@wakeelak/channels";
import { fakeClaude, text, tool } from "./fake-claude";

describe.skipIf(!process.env.TEST_DATABASE_URL)("approval mode", () => {
  let agent: typeof import("@wakeelak/agent");
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let widget: typeof import("@/lib/data/widget");
  let inbox: typeof import("@/lib/data/inbox");
  let accounts: typeof import("@/lib/data/accounts");
  let data: typeof import("@/lib/data/business");
  let hours: typeof import("@/lib/data/hours");
  const TZ = "Europe/Helsinki";
  const D = "2030-05-07";

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    ch = await import("@wakeelak/channels");
    widget = await import("@/lib/data/widget");
    inbox = await import("@/lib/data/inbox");
    accounts = await import("@/lib/data/accounts");
    data = await import("@/lib/data/business");
    hours = await import("@/lib/data/hours");
  });

  async function business(approval = true) {
    const email = `${randomUUID()}@t.local`;
    const { businessId, userId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: TZ, ownerName: "Liisa", email, password: "12345678", locale: "en" });
    await agent.setSubscription(businessId, { plan: "growth", status: "active", currentPeriodEnd: new Date("2031-01-01T00:00:00Z") });
    await data.setApprovalMode(businessId, approval);
    await dbm.db.insert(dbm.services).values({ businessId, name: "Haircut", priceMinor: 3000, durationMin: 30 });
    await hours.setHours(businessId, null, Array.from({ length: 7 }, (_, d) => ({ weekday: d, opens: "09:00", closes: "18:00" })));
    return { businessId, userId, email };
  }
  async function visitor(businessId: string, message: string) {
    const v = randomUUID();
    const saved = await widget.addVisitorMessage(businessId, v, message);
    return { v, id: saved.conversationId };
  }
  const appts = (businessId: string) => dbm.db.select().from(dbm.appointments).where(orm.eq(dbm.appointments.businessId, businessId));
  const book = (time: string) => tool("book_appointment", { service: "Haircut", date: D, time, customer_name: "Matti" });
  const used = async (businessId: string) => (await agent.monthUsage(businessId)).conversations;

  it("the reply and the booking wait; sending does both, once", async () => {
    const { businessId } = await business();
    const { v, id } = await visitor(businessId, "Book a haircut at 10");
    const { client } = fakeClaude([book("10:00"), text("Booked for 10:00!")]);
    const r = await agent.processConversation(client, id);
    expect(r).toMatchObject({ status: "drafted", handoff: false });

    // nothing has happened yet, and the customer sees only that the message arrived
    expect(await appts(businessId)).toHaveLength(0);
    const seen = await widget.visitorMessages(businessId, v);
    expect([seen.review, seen.messages.map((m) => m.role)]).toEqual([true, ["customer"]]);
    expect(JSON.stringify(seen)).not.toContain("Booked for 10:00");
    const c = (await inbox.getConversation(businessId, id))!;
    expect(c.draft!.actions).toEqual([expect.objectContaining({ name: "book_appointment", info: { service: "Haircut", date: D, time: "10:00" } })]);
    expect((await inbox.listConversations(businessId, "attention")).map((x) => [x.id, x.draft])).toEqual([[id, true]]);
    expect((await inbox.inboxCounts(businessId)).attention).toBe(1);
    expect(await used(businessId)).toBe(1);

    // another business can't touch it
    const other = await business();
    expect(await agent.approveDraft(other.businessId, c.draft!.id, "x")).toEqual({ ok: false, why: "gone" });
    expect(await agent.discardDraft(other.businessId, c.draft!.id)).toBeNull();

    const sent = await agent.approveDraft(businessId, c.draft!.id, c.draft!.body);
    expect(sent.ok).toBe(true);
    expect((await appts(businessId)).map((a) => [a.source, a.startsAt])).toEqual([["agent", agent.zonedTime(D, "10:00", TZ)]]);
    const after = await widget.visitorMessages(businessId, v);
    expect([after.review, after.messages.at(-1)]).toEqual([false, expect.objectContaining({ role: "agent", body: "Booked for 10:00!" })]);
    expect(await agent.approveDraft(businessId, c.draft!.id, c.draft!.body)).toEqual({ ok: false, why: "gone" });
    expect(await appts(businessId)).toHaveLength(1);
  });

  it("an edited reply is saved as the team's; a discarded one changes nothing", async () => {
    const { businessId } = await business();
    const a = await visitor(businessId, "Hello");
    await agent.processConversation(fakeClaude([text("Hi there")]).client, a.id);
    let d = (await inbox.getConversation(businessId, a.id))!.draft!;
    await agent.approveDraft(businessId, d.id, "Hi Matti!");
    expect((await widget.visitorMessages(businessId, a.v)).messages.at(-1)).toMatchObject({ role: "staff", body: "Hi Matti!" });

    const b = await visitor(businessId, "Book a haircut at 11");
    await agent.processConversation(fakeClaude([book("11:00"), text("Done")]).client, b.id);
    d = (await inbox.getConversation(businessId, b.id))!.draft!;
    expect(await agent.discardDraft(businessId, d.id)).toBe(b.id);
    expect(await appts(businessId)).toHaveLength(0);
    expect((await widget.visitorMessages(businessId, b.v)).messages).toHaveLength(1);
    // the conversation was counted when the draft was written, and isn't counted again
    await widget.addVisitorMessage(businessId, b.v, "Hello?");
    await agent.processConversation(fakeClaude([text("Sorry!")]).client, b.id);
    expect(await used(businessId)).toBe(2);
  });

  it("a new message replaces the draft and tells the model what has not happened", async () => {
    const { businessId } = await business();
    const { v, id } = await visitor(businessId, "Book a haircut at 10");
    await agent.processConversation(fakeClaude([book("10:00"), text("Booked for 10:00")]).client, id);
    const first = (await inbox.getConversation(businessId, id))!.draft!;
    await widget.addVisitorMessage(businessId, v, "make it 12 instead");
    const second = fakeClaude([book("12:00"), text("Booked for 12:00")]);
    await agent.processConversation(second.client, id);
    const note = JSON.stringify(second.requests[0].messages.at(-1));
    expect(note).toContain("have NOT been made");
    expect(note).toContain("10:00");
    expect(note).not.toContain("Booked for 10:00");
    const d = (await inbox.getConversation(businessId, id))!.draft!;
    expect(d.actions.map((a) => a.info.time)).toEqual(["12:00"]);
    expect(await agent.approveDraft(businessId, first.id, first.body)).toEqual({ ok: false, why: "gone" });
  });

  it("if the time was taken meanwhile, nothing is sent and the draft stays", async () => {
    const { businessId } = await business();
    const { v, id } = await visitor(businessId, "Book a haircut at 10");
    await agent.processConversation(fakeClaude([book("10:00"), text("Booked")]).client, id);
    const d = (await inbox.getConversation(businessId, id))!.draft!;
    const [c] = await dbm.db.insert(dbm.customers).values({ businessId, name: "Anna" }).returning();
    const start = agent.zonedTime(D, "10:00", TZ);
    await dbm.db.insert(dbm.appointments).values({ businessId, customerId: c.id, startsAt: start, endsAt: new Date(start.getTime() + 1_800_000) });
    expect(await agent.approveDraft(businessId, d.id, d.body)).toMatchObject({ ok: false, why: "action" });
    expect((await inbox.getConversation(businessId, id))!.draft).toMatchObject({ id: d.id, actions: d.actions });
    expect((await widget.visitorMessages(businessId, v)).messages).toHaveLength(1);
  });

  it("cancelling waits too", async () => {
    const { businessId } = await business();
    const { v, id } = await visitor(businessId, "Book a haircut at 10");
    await agent.processConversation(fakeClaude([book("10:00"), text("Booked")]).client, id);
    let d = (await inbox.getConversation(businessId, id))!.draft!;
    await agent.approveDraft(businessId, d.id, d.body);
    const [appt] = await appts(businessId);
    await widget.addVisitorMessage(businessId, v, "cancel it please");
    await agent.processConversation(fakeClaude([tool("cancel_appointment", { appointment_id: appt.id }), text("Cancelled")]).client, id);
    expect((await appts(businessId))[0].status).toBe("confirmed");
    d = (await inbox.getConversation(businessId, id))!.draft!;
    expect(d.actions[0]).toMatchObject({ name: "cancel_appointment", info: { service: "Haircut", time: "10:00" } });
    await agent.approveDraft(businessId, d.id, d.body);
    expect((await appts(businessId))[0].status).toBe("cancelled");
  });

  it("a handoff alerts the team at once; a staff reply or closing removes the draft", async () => {
    const { businessId, userId } = await business();
    const { id } = await visitor(businessId, "I want my money back");
    await agent.processConversation(fakeClaude([tool("handoff_to_human", { reason: "refund", summary: "Refund" }), text("A colleague will reply")]).client, id);
    let c = (await inbox.getConversation(businessId, id))!;
    expect([c.status, !!c.draft]).toEqual(["needs_human", true]);
    await inbox.staffReply(businessId, id, userId, "Hello, I'll help");
    c = (await inbox.getConversation(businessId, id))!;
    expect(c.draft).toBeNull();
  });

  it("no draft if the team takes over while the reply is being written", async () => {
    const { businessId, userId } = await business();
    const { id } = await visitor(businessId, "Hello");
    const { client } = fakeClaude([text("Hi")]);
    const create = client.beta.messages.create.bind(client.beta.messages);
    client.beta.messages.create = (async (req: Parameters<typeof create>[0]) => {
      await inbox.takeOver(businessId, id, userId);
      return create(req);
    }) as typeof client.beta.messages.create;
    expect(await agent.processConversation(client, id)).toEqual({ status: "skipped", reason: "not_bot" });
    expect((await inbox.getConversation(businessId, id))!.draft).toBeNull();
  });

  it("WhatsApp: after 24 hours nothing is sent or changed", async () => {
    const { businessId } = await business();
    const [channel] = await dbm.db.insert(dbm.channels).values({ businessId, kind: "whatsapp", externalId: randomUUID() }).returning();
    const [customer] = await dbm.db.insert(dbm.customers).values({ businessId, phone: "358401234567" }).returning();
    const [conv] = await dbm.db.insert(dbm.conversations).values({ businessId, customerId: customer.id, channelId: channel.id }).returning();
    await dbm.db.insert(dbm.messages).values({ businessId, conversationId: conv.id, role: "customer", body: "Book at 10" });
    await agent.processConversation(fakeClaude([book("10:00"), text("Booked")]).client, conv.id);
    const d = (await inbox.getConversation(businessId, conv.id))!.draft!;
    expect(await agent.approveDraft(businessId, d.id, d.body, new Date(Date.now() + 25 * 3_600_000))).toEqual({ ok: false, why: "window" });
    expect(await appts(businessId)).toHaveLength(0);
  });

  it("without approval mode the reply goes out as before; STOP is answered even with it", async () => {
    const off = await business(false);
    const a = await visitor(off.businessId, "Hello");
    expect((await agent.processConversation(fakeClaude([text("Hi")]).client, a.id)).status).toBe("replied");
    const on = await business();
    const b = await visitor(on.businessId, "STOP");
    expect((await agent.processConversation(fakeClaude([]).client, b.id)).status).toBe("replied");
  });

  it("the owner is emailed about a waiting reply, at most once per half hour", async () => {
    const { businessId, email } = await business();
    const mails: Mail[] = [];
    const notify = (at: number) => ch.notifyDraftWaiting(businessId, new Date(at), async (m) => { mails.push(m); });
    const t0 = Date.now();
    expect(await notify(t0 - 40 * 60_000)).toBe(false); // nothing waiting
    await dbm.db.update(dbm.businesses).set({ draftNoticeAt: null }).where(orm.eq(dbm.businesses.id, businessId));
    const { id } = await visitor(businessId, "Secret question from a customer");
    await agent.processConversation(fakeClaude([text("Secret answer")]).client, id);
    expect(await notify(t0)).toBe(true);
    expect(await notify(t0 + 10 * 60_000)).toBe(false);
    expect(await notify(t0 + 31 * 60_000)).toBe(true);
    expect(mails.map((m) => m.to)).toEqual([email, email]);
    expect(mails[0].text).toContain("1 reply is waiting");
    expect(mails[0].text + mails[0].html).not.toContain("Secret");
  });
});
