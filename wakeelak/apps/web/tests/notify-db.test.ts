/** The assistant's notifications to the team (needs TEST_DATABASE_URL). */
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { isPushEndpoint } from "@wakeelak/channels";

describe("push addresses", () => {
  it("are only the browsers' own push services, over https", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://web.push.apple.com/QOabc", "https://wns2-db5p.notify.windows.com/w/?token=x"]) {
      expect(isPushEndpoint(ok)).toBe(true);
    }
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com.test/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "nonsense"]) {
      expect(isPushEndpoint(bad)).toBe(false);
    }
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("notifications", () => {
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let agent: typeof import("@wakeelak/agent");
  let channels: typeof import("@wakeelak/channels");
  let accounts: typeof import("@/lib/data/accounts");
  let data: typeof import("@/lib/data/notifications");
  let profile: typeof import("@/lib/data/profile");

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    agent = await import("@wakeelak/agent");
    channels = await import("@wakeelak/channels");
    accounts = await import("@/lib/data/accounts");
    data = await import("@/lib/data/notifications");
    profile = await import("@/lib/data/profile");
    await dbm.db.delete(dbm.appSecrets); // keys left by a run with another ENCRYPTION_KEY
  });

  const device = () => {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    return { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  };

  async function shop() {
    const email = `${randomUUID()}@t.local`;
    const r = await accounts.createBusinessWithOwner({ businessName: "صالون", businessType: "صالون", timezone: "Europe/Helsinki", ownerName: "دانة", email, password: "12345678", locale: "ar" });
    const [staff] = await dbm.db.insert(dbm.users).values({ businessId: r.businessId, name: "Sara", email: `${randomUUID()}@t.local`, passwordHash: "x", role: "staff", locale: "fi" }).returning();
    return { ...r, staffId: staff.id };
  }

  const collect = () => {
    const sent: { to: string; body: string; url: string; dir: string }[] = [];
    return { sent, sender: async (to: { endpoint: string }, payload: string) => void sent.push({ to: to.endpoint, ...JSON.parse(payload) }) };
  };

  it("are noted only for what was asked, and repeats within ten minutes once", async () => {
    const { businessId, userId } = await shop();
    expect(await agent.noteDraft(businessId, "c1")).toBe(true);
    expect(await agent.noteDraft(businessId, "c1")).toBe(false);
    expect(await agent.noteDraft(businessId, "c2")).toBe(true);
    await data.setNotificationSettings(businessId, { notifyEvents: ["handoff"], notifyWho: "managers" });
    expect(await agent.noteNewMail(businessId)).toBe(false);
    await agent.noteBooking(businessId, "booked", { service: "قص", date: "2027-01-05", time: "14:00" });
    expect(await data.listNotifications(businessId)).toHaveLength(2);
    expect(await data.unreadCount(businessId, userId)).toBe(2);
    await data.markSeen(userId);
    expect(await data.unreadCount(businessId, userId)).toBe(0);
    expect(await data.listNotifications((await shop()).businessId)).toEqual([]);
  });

  it("notes a handoff once", async () => {
    const { businessId } = await shop();
    const [c] = await dbm.db.insert(dbm.customers).values({ businessId, name: "Noora" }).returning();
    const [conv] = await dbm.db.insert(dbm.conversations).values({ businessId, customerId: c.id, status: "needs_human" }).returning();
    expect(await agent.noteHandoff(conv.id)).toBe(false);
    await dbm.db.insert(dbm.handoffs).values({ businessId, conversationId: conv.id, reason: "complaint", summary: "x" });
    expect(await agent.noteHandoff(conv.id)).toBe(true);
    expect(await agent.noteHandoff(conv.id)).toBe(false);
    const [n] = await data.listNotifications(businessId);
    expect(n.link).toBe(`/dashboard/inbox/${conv.id}`);
    expect(n.text).not.toContain("Noora");
  });

  it("reach the chosen people's devices once, in their language", async () => {
    const { businessId, userId, staffId } = await shop();
    const owner = device(), staff = device();
    await channels.savePushSubscription(userId, "s1", owner);
    await channels.savePushSubscription(staffId, "s2", staff);
    await agent.noteBooking(businessId, "booked", { service: "قص", date: "2027-01-05", time: "14:00" });
    const first = collect();
    await channels.deliverNotifications(new Date(), first.sender, [businessId]);
    await channels.deliverNotifications(new Date(), first.sender, [businessId]);
    expect(first.sent).toHaveLength(1);
    expect(first.sent[0]).toMatchObject({ to: owner.endpoint, dir: "rtl", url: "/dashboard/calendar?d=2027-01-05" });
    expect(first.sent[0].body).toContain("حجز جديد: قص");

    await data.setNotificationSettings(businessId, { notifyEvents: ["draft"], notifyWho: "team" });
    await agent.noteDraft(businessId, "c9");
    const second = collect();
    await channels.deliverNotifications(new Date(), second.sender, [businessId]);
    expect(second.sent.map((s) => [s.to, s.dir]).sort()).toEqual([[owner.endpoint, "rtl"], [staff.endpoint, "ltr"]].sort());
  });

  it("forgets a device the push service no longer knows, or whose owner changed the password", async () => {
    const { userId } = await shop();
    const gone = device(), kept = device(), other = device();
    await channels.savePushSubscription(userId, "this", kept);
    await channels.savePushSubscription(userId, "lost-phone", gone);
    const sender = async (to: { endpoint: string }) => { if (to.endpoint === gone.endpoint) throw Object.assign(new Error("gone"), { statusCode: 410 }); };
    expect(await channels.sendTestPush(userId, "ar", "x", sender)).toBe(1);
    const mine = async () => (await dbm.db.select().from(dbm.pushSubscriptions).where(orm.eq(dbm.pushSubscriptions.userId, userId))).map((s) => s.endpoint);
    expect(await mine()).toEqual([kept.endpoint]);
    await channels.savePushSubscription(userId, "lost-phone", other);
    await profile.changePassword(userId, "12345678", "new-password", "this");
    expect(await mine()).toEqual([kept.endpoint]);
  });

  it("makes its signing keys once, stored encrypted, and can encrypt a real message", async () => {
    const a = await channels.vapidKeys(), b = await channels.vapidKeys();
    expect(a).toEqual(b);
    const [row] = await dbm.db.select().from(dbm.appSecrets);
    expect(row.value).not.toContain(a.privateKey);
    const { generateRequestDetails } = await import("web-push");
    const d = device();
    const req = generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, "مرحبا", { vapidDetails: { subject: "https://app.example.com", ...generateVAPIDKeys() } });
    expect(req.headers["Content-Encoding"]).toBe("aes128gcm");
  });
});
