/** The email sent when a conversation needs a person (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Mail } from "@wakeelak/channels";

describe.skipIf(!process.env.TEST_DATABASE_URL)("handoff alerts", () => {
  let ch: typeof import("@wakeelak/channels");
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  let business: typeof import("@/lib/data/business");

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    ch = await import("@wakeelak/channels");
    accounts = await import("@/lib/data/accounts");
    business = await import("@/lib/data/business");
  });

  async function shop() {
    const owner = `${randomUUID()}@t.local`, admin = `${randomUUID()}@t.local`, staff = `${randomUUID()}@t.local`;
    const { businessId } = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email: owner, password: "12345678", locale: "en" });
    await dbm.db.insert(dbm.users).values([
      { businessId, name: "Admin", email: admin, passwordHash: "x", role: "admin", locale: "fi" },
      { businessId, name: "Staff", email: staff, passwordHash: "x", role: "staff" },
    ]);
    return { businessId, owner, admin, staff };
  }

  async function handoff(businessId: string, at = new Date()) {
    const [customer] = await dbm.db.insert(dbm.customers).values({ businessId, name: "Matti Meikäläinen" }).returning();
    const [conv] = await dbm.db.insert(dbm.conversations).values({ businessId, customerId: customer.id, status: "needs_human" }).returning();
    await dbm.db.insert(dbm.handoffs).values({ businessId, conversationId: conv.id, reason: "complaint", summary: "salainen valitus", createdAt: at });
    return conv.id;
  }

  const inbox = () => {
    const sent: Mail[] = [];
    return { sent, send: async (m: Mail) => void sent.push(m) };
  };
  const later = (from: Date, min: number) => new Date(from.getTime() + min * 60_000);

  it("emails the owner and admins at once, in their language, without customer data", async () => {
    const s = await shop();
    const id = await handoff(s.businessId);
    const { sent, send } = inbox();
    expect(await ch.notifyHandoffsFor(id, new Date(), send)).toEqual({ on: true, sent: 2 });
    expect(sent.map((m) => m.to).sort()).toEqual([s.owner, s.admin].sort());
    expect(sent.find((m) => m.to === s.owner)!.text).toContain("1 conversation is waiting");
    expect(sent.find((m) => m.to === s.admin)!.subject).toContain("asiakas tarvitsee ihmistä");
    expect(JSON.stringify(sent)).not.toMatch(/Matti|salainen/);
    // the same handoff is never announced twice
    expect((await ch.processHandoffAlerts(later(new Date(), 10), send, [s.businessId])).sent).toBe(0);
  });

  it("holds back a second alert for five minutes, then the tick sends it", async () => {
    const s = await shop();
    const now = new Date();
    const { sent, send } = inbox();
    await ch.notifyHandoffsFor(await handoff(s.businessId), now, send);
    expect(await ch.notifyHandoffsFor(await handoff(s.businessId), later(now, 1), send)).toEqual({ on: true, sent: 0 });
    expect((await ch.processHandoffAlerts(later(now, 4), send, [s.businessId])).sent).toBe(0);
    expect((await ch.processHandoffAlerts(later(now, 6), send, [s.businessId])).sent).toBe(2);
    expect(sent.at(-1)!.text).toMatch(/2 /);
  });

  it("sends nothing for a conversation someone already took, an old one, or when turned off", async () => {
    const s = await shop();
    const { sent, send } = inbox();
    const taken = await handoff(s.businessId);
    await dbm.db.update(dbm.conversations).set({ status: "human" }).where(orm.eq(dbm.conversations.id, taken));
    await handoff(s.businessId, new Date(Date.now() - 25 * 3_600_000));
    expect((await ch.processHandoffAlerts(new Date(), send, [s.businessId])).sent).toBe(0);

    await business.setHandoffAlerts(s.businessId, "off");
    expect(await ch.notifyHandoffsFor(await handoff(s.businessId), new Date(), send)).toEqual({ on: false, sent: 0 });
    await business.setHandoffAlerts(s.businessId, "team");
    expect((await ch.processHandoffAlerts(new Date(), send, [s.businessId])).sent).toBe(3);
    expect(sent.map((m) => m.to)).toContain(s.staff);
  });

  it("tries again when the mail server fails", async () => {
    const s = await shop();
    const id = await handoff(s.businessId);
    const now = new Date();
    await expect(ch.notifyHandoffsFor(id, now, async () => { throw new Error("smtp down"); })).rejects.toThrow("smtp down");
    const { send } = inbox();
    expect((await ch.processHandoffAlerts(later(now, 1), send, [s.businessId])).sent).toBe(2);
  });
});
