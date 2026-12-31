/** The platform's owner and assistants (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { knownPermissions, platformCan } from "@/lib/platform";

describe("platform permissions", () => {
  it("the owner may do everything, an assistant only what was ticked", () => {
    expect(platformCan({ owner: true, permissions: [] }, "suspend")).toBe(true);
    expect(platformCan({ owner: false, permissions: ["feedback"] }, "feedback")).toBe(true);
    expect(platformCan({ owner: false, permissions: ["feedback"] }, "suspend")).toBe(false);
    expect(platformCan(null, "feedback")).toBe(false);
    expect(knownPermissions(["support", "everything", "owner"])).toEqual(["support"]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("platform team", () => {
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  let account: typeof import("@/lib/data/account");
  let team: typeof import("@/lib/data/platform-team");
  let platform: typeof import("@/lib/data/platform");
  let feedback: typeof import("@/lib/data/feedback");

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    accounts = await import("@/lib/data/accounts");
    account = await import("@/lib/data/account");
    team = await import("@/lib/data/platform-team");
    platform = await import("@/lib/data/platform");
    feedback = await import("@/lib/data/feedback");
    // as on a new server: nobody runs the platform yet
    await dbm.db.delete(dbm.platformStaff);
    await dbm.db.delete(dbm.platformInvites);
  });

  const mail = () => `${randomUUID()}@t.local`;
  const signup = async () => {
    const email = mail();
    const r = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email, password: "12345678", locale: "fi" });
    return { ...r, email };
  };
  const rows = () => dbm.db.select().from(dbm.platformStaff);
  let boss: Awaited<ReturnType<typeof signup>>;

  it("the first account owns the platform, and later ones never do", async () => {
    boss = await signup();
    const later = await signup();
    expect(await rows()).toMatchObject([{ userId: boss.userId, owner: true }]);
    expect(await team.ownerBusinessId()).toBe(boss.businessId);
    expect(await team.mayTouch({ owner: false }, boss.businessId)).toBe(false);
    expect(await team.mayTouch({ owner: false }, later.businessId)).toBe(true);
    expect(await team.mayTouch({ owner: true }, boss.businessId)).toBe(true);
  });

  it("an invited assistant gets the ticked rights, in a workspace that is no shop", async () => {
    const email = mail();
    const token = await team.invitePlatformAssistant({ name: "Sami", email: email.toUpperCase(), locale: "fi", permissions: ["feedback", "nonsense"] });
    expect(await team.platformInviteByToken(token)).toMatchObject({ name: "Sami", email });
    const { userId } = await team.acceptPlatformInvite(token, "assistant-pass");
    expect(await accounts.checkCredentials(email, "assistant-pass")).toBe(userId);
    await expect(team.acceptPlatformInvite(token, "another-pass")).rejects.toBeInstanceOf(team.PlatformInviteInvalidError);
    expect((await team.listStaff()).map((s) => [s.owner, s.permissions])).toEqual([[true, []], [false, ["feedback"]]]);

    const [u] = await dbm.db.select({ internal: dbm.businesses.internal, brief: dbm.businesses.dailyBriefEnabled, id: dbm.businesses.id }).from(dbm.users)
      .innerJoin(dbm.businesses, orm.eq(dbm.businesses.id, dbm.users.businessId)).where(orm.eq(dbm.users.id, userId));
    expect(u).toMatchObject({ internal: true, brief: false });
    expect((await platform.platformBusinesses()).map((r) => r.b.id)).not.toContain(u.id);
    // only those who handle messages are told about one
    expect((await team.staffToNotify("feedback")).map((s) => s.email).sort()).toEqual([boss.email, email].sort());
    expect((await team.staffToNotify("suspend")).map((s) => s.email)).toEqual([boss.email]);

    // an address that has an account can't be invited, the owner's included
    await expect(team.invitePlatformAssistant({ name: "X", email: boss.email, locale: "fi", permissions: [] })).rejects.toBeInstanceOf(accounts.EmailTakenError);

    await team.setAssistantPermissions(userId, ["suspend"]);
    expect((await team.listStaff())[1].permissions).toEqual(["suspend"]);
    await team.removeAssistant(userId);
    expect(await accounts.checkCredentials(email, "assistant-pass")).toBeNull();
    expect(await rows()).toHaveLength(1);
  });

  it("nothing changes or removes the owner, or deletes their business", async () => {
    await team.setAssistantPermissions(boss.userId, []);
    await team.removeAssistant(boss.userId);
    expect(await rows()).toMatchObject([{ userId: boss.userId, owner: true }]);
    await expect(account.deleteBusiness(boss.businessId)).rejects.toBeInstanceOf(account.PlatformOwnerError);
    expect(await accounts.checkCredentials(boss.email, "12345678")).toBe(boss.userId);
  });

  it("an expired or cancelled invitation opens nothing", async () => {
    const token = await team.invitePlatformAssistant({ name: "Late", email: mail(), locale: "en", permissions: [] });
    await dbm.db.update(dbm.platformInvites).set({ expiresAt: new Date(Date.now() - 1000) });
    await expect(team.acceptPlatformInvite(token, "assistant-pass")).rejects.toBeInstanceOf(team.PlatformInviteInvalidError);
    const again = await team.invitePlatformAssistant({ name: "Gone", email: mail(), locale: "en", permissions: [] });
    for (const i of await team.listPlatformInvites()) await team.cancelPlatformInvite(i.id);
    expect(await team.platformInviteByToken(again)).toBeNull();
  });

  it("emails a new message to the owner", async () => {
    const b = await signup();
    const [f] = await dbm.db.insert(dbm.platformFeedback).values({ businessId: b.businessId, userId: b.userId, kind: "bug", body: "Ei toimi" }).returning();
    const sent: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((s: string) => void sent.push(s));
    process.env.SMTP_URL = "log";
    try {
      await feedback.notifyAdmins(f.id, "http://app.test");
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain(`to=${boss.email}`);
    } finally {
      delete process.env.SMTP_URL;
      log.mockRestore();
    }
  });
});
