/** A member's own account, and editing a service (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.TEST_DATABASE_URL)("my account and editing a service", () => {
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let accounts: typeof import("@/lib/data/accounts");
  let profile: typeof import("@/lib/data/profile");
  let resets: typeof import("@/lib/data/password-resets");
  let services: typeof import("@/lib/data/services");
  const admins = process.env.PLATFORM_ADMIN_EMAILS;
  const mail = () => `${randomUUID()}@t.local`;

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "Boss@Platform.test";
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    accounts = await import("@/lib/data/accounts");
    profile = await import("@/lib/data/profile");
    resets = await import("@/lib/data/password-resets");
    services = await import("@/lib/data/services");
  });
  afterAll(() => { process.env.PLATFORM_ADMIN_EMAILS = admins; });

  async function owner() {
    const email = mail();
    const r = await accounts.createBusinessWithOwner({ businessName: "Salon", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Liisa", email, password: "12345678", locale: "en" });
    return { ...r, email };
  }
  const session = async (userId: string, tokenHash: string) => { await dbm.db.insert(dbm.sessions).values({ userId, tokenHash, expiresAt: new Date(Date.now() + 60_000) }); };

  it("asks for the email change with the password, and never for a taken or a platform address", async () => {
    const a = await owner(), b = await owner();
    await expect(profile.requestEmailChange(a.userId, mail(), "wrong-password")).rejects.toBeInstanceOf(profile.WrongPasswordError);
    await expect(profile.requestEmailChange(a.userId, b.email.toUpperCase(), "12345678")).rejects.toBeInstanceOf(accounts.EmailTakenError);
    await expect(profile.requestEmailChange(a.userId, "boss@platform.test", "12345678")).rejects.toBeInstanceOf(accounts.EmailTakenError);
    expect(await profile.requestEmailChange(a.userId, a.email.toUpperCase(), "12345678")).toBeNull();
    expect(await profile.pendingEmail(a.userId)).toBeNull();
  });

  it("changes the email only when the link is used with the password, once", async () => {
    const a = await owner();
    const reset = (await resets.createPasswordReset(a.email))!.token;
    const first = (await profile.requestEmailChange(a.userId, mail(), "12345678"))!;
    const next = mail();
    const link = (await profile.requestEmailChange(a.userId, next.toUpperCase(), "12345678"))!;
    // nothing has changed yet, and only the latest link counts
    expect(await accounts.checkCredentials(a.email, "12345678")).toBe(a.userId);
    expect(await profile.pendingEmail(a.userId)).toBe(next);
    expect(await profile.emailChangeByToken(first)).toBeNull();
    await expect(profile.confirmEmailChange(link, "wrong-password")).rejects.toBeInstanceOf(profile.WrongPasswordError);
    expect(await profile.confirmEmailChange(link, "12345678")).toMatchObject({ oldEmail: a.email, email: next });
    expect(await accounts.checkCredentials(next, "12345678")).toBe(a.userId);
    expect(await accounts.checkCredentials(a.email, "12345678")).toBeNull();
    expect(await resets.passwordResetIsValid(reset)).toBe(false);
    await expect(profile.confirmEmailChange(link, "12345678")).rejects.toBeInstanceOf(profile.ChangeInvalidError);
  });

  it("drops a waiting change when it is cancelled, expires, or the password changes", async () => {
    const a = await owner();
    const ask = async () => (await profile.requestEmailChange(a.userId, mail(), "12345678"))!;
    let link = await ask();
    await profile.cancelEmailChange(a.userId);
    expect(await profile.emailChangeByToken(link)).toBeNull();
    link = await ask();
    await dbm.db.update(dbm.emailChanges).set({ expiresAt: new Date(Date.now() - 1000) }).where(orm.eq(dbm.emailChanges.userId, a.userId));
    await expect(profile.confirmEmailChange(link, "12345678")).rejects.toBeInstanceOf(profile.ChangeInvalidError);
    link = await ask();
    await profile.changePassword(a.userId, "12345678", "new-password", null);
    expect(await profile.emailChangeByToken(link)).toBeNull();
    link = (await profile.requestEmailChange(a.userId, mail(), "new-password"))!;
    await resets.completePasswordReset((await resets.createPasswordReset(a.email))!.token, "third-password");
    expect(await profile.emailChangeByToken(link)).toBeNull();
  });

  it("refuses the link when the address was taken in the meantime", async () => {
    const a = await owner();
    const wanted = mail();
    const link = (await profile.requestEmailChange(a.userId, wanted, "12345678"))!;
    await accounts.createBusinessWithOwner({ businessName: "Other", businessType: "Kahvila", timezone: "Europe/Helsinki", ownerName: "Ville", email: wanted, password: "12345678", locale: "en" });
    await expect(profile.confirmEmailChange(link, "12345678")).rejects.toBeInstanceOf(accounts.EmailTakenError);
    expect(await accounts.checkCredentials(a.email, "12345678")).toBe(a.userId);
  });

  it("changes the password and signs out the other devices only", async () => {
    const a = await owner(), b = await owner();
    const [here, there, other] = [randomUUID(), randomUUID(), randomUUID()];
    await session(a.userId, here);
    await session(a.userId, there);
    await session(b.userId, other);
    await expect(profile.changePassword(a.userId, "wrong-password", "new-password", here)).rejects.toBeInstanceOf(profile.WrongPasswordError);
    await profile.changePassword(a.userId, "12345678", "new-password", here);
    expect(await accounts.checkCredentials(a.email, "new-password")).toBe(a.userId);
    const left = await dbm.db.select({ h: dbm.sessions.tokenHash }).from(dbm.sessions).where(orm.inArray(dbm.sessions.tokenHash, [here, there, other]));
    expect(left.map((x) => x.h).sort()).toEqual([here, other].sort());
  });

  it("edits a service of its own business only", async () => {
    const a = await owner(), b = await owner();
    await services.createService(a.businessId, { name: "Cut", priceMinor: 3000, durationMin: 30 });
    const [s] = await services.listServices(a.businessId);
    const next = { name: "Cut and wash", priceMinor: 4550, durationMin: 45 };
    expect(await services.updateService(b.businessId, s.id, next)).toBe(false);
    expect((await services.listServices(a.businessId))[0]).toMatchObject({ name: "Cut" });
    expect(await services.updateService(a.businessId, s.id, next)).toBe(true);
    expect((await services.listServices(a.businessId))[0]).toMatchObject(next);
  });
});
