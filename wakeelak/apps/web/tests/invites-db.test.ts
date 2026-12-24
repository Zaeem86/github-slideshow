/** Team invitations and forgotten passwords, against the database (needs TEST_DATABASE_URL). */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { inviteEmail, resetEmail } from "@/lib/emails";

describe.skipIf(!process.env.TEST_DATABASE_URL)("invitations and password resets", () => {
  let dbm: typeof import("@wakeelak/db");
  let orm: typeof import("drizzle-orm");
  let inv: typeof import("@/lib/data/invites");
  let pr: typeof import("@/lib/data/password-resets");
  let accounts: typeof import("@/lib/data/accounts");
  let agent: typeof import("@wakeelak/agent");
  const mail = () => `${randomUUID()}@t.local`;
  let mk: (plan?: string) => Promise<{ businessId: string; userId: string }>;

  beforeAll(async () => {
    dbm = await import("@wakeelak/db");
    orm = await import("drizzle-orm");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(dbm.db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    inv = await import("@/lib/data/invites");
    pr = await import("@/lib/data/password-resets");
    accounts = await import("@/lib/data/accounts");
    agent = await import("@wakeelak/agent");
    mk = async (plan) => {
      const r = await accounts.createBusinessWithOwner({ businessName: "Kampaamo", businessType: "Kampaamo", timezone: "Europe/Helsinki", ownerName: "Omistaja", email: mail(), password: "12345678" });
      if (plan) await dbm.db.update(dbm.businesses).set({ plan, subscriptionStatus: "active", currentPeriodEnd: new Date(Date.now() + 30 * 86400e3) }).where(orm.eq(dbm.businesses.id, r.businessId));
      return r;
    };
  });

  const invite = (businessId: string, email = mail(), locale = "sv") => inv.createInvitation(businessId, { name: "Sara", email, role: "staff", locale }, null);

  it("accepting creates the member with their own password and language; the link works once", async () => {
    const { businessId } = await mk();
    const email = mail();
    const token = await invite(businessId, email);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await dbm.db.select().from(dbm.invitations).where(orm.eq(dbm.invitations.businessId, businessId));
    expect(stored[0].tokenHash).not.toBe(token); // only the hash is stored
    expect((await inv.invitationByToken(token))?.business).toBe("Kampaamo");
    const { userId } = await inv.acceptInvitation(token, "oma-salasana");
    const [u] = await dbm.db.select().from(dbm.users).where(orm.eq(dbm.users.id, userId));
    expect([u.businessId, u.role, u.locale, u.email]).toEqual([businessId, "staff", "sv", email]);
    expect(await accounts.checkCredentials(email, "oma-salasana")).toBe(userId);
    expect(await inv.invitationByToken(token)).toBeNull();
    await expect(inv.acceptInvitation(token, "toinen-salasana")).rejects.toBeInstanceOf(inv.InviteInvalidError);
  });

  it("an expired link does not work", async () => {
    const { businessId } = await mk();
    const token = await invite(businessId);
    await dbm.db.update(dbm.invitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(orm.eq(dbm.invitations.businessId, businessId));
    expect(await inv.invitationByToken(token)).toBeNull();
    await expect(inv.acceptInvitation(token, "12345678")).rejects.toBeInstanceOf(inv.InviteInvalidError);
  });

  it("inviting the same email again, or sending a new link, retires the old link", async () => {
    const { businessId } = await mk();
    const email = mail();
    const first = await invite(businessId, email);
    const second = await invite(businessId, email.toUpperCase());
    expect(await inv.invitationByToken(first)).toBeNull();
    expect(await inv.invitationByToken(second)).not.toBeNull();
    expect(await inv.listOpenInvitations(businessId)).toHaveLength(1);
    const [open] = await inv.listOpenInvitations(businessId);
    const renewed = await inv.renewInvitation(businessId, open.id);
    expect(renewed?.email.toLowerCase()).toBe(email);
    expect(await inv.invitationByToken(second)).toBeNull();
    expect(await inv.invitationByToken(renewed!.token)).not.toBeNull();
  });

  it("another business cannot renew or cancel an invitation", async () => {
    const A = await mk(), B = await mk();
    const token = await invite(A.businessId);
    const [open] = await inv.listOpenInvitations(A.businessId);
    expect(await inv.renewInvitation(B.businessId, open.id)).toBeNull();
    await inv.cancelInvitation(B.businessId, open.id);
    expect(await inv.invitationByToken(token)).not.toBeNull();
    await inv.cancelInvitation(A.businessId, open.id);
    expect(await inv.invitationByToken(token)).toBeNull();
  });

  it("an email that already has an account cannot be invited", async () => {
    const A = await mk(), B = await mk();
    const email = mail();
    await inv.acceptInvitation(await invite(A.businessId, email), "12345678");
    await expect(invite(B.businessId, email.toUpperCase())).rejects.toBeInstanceOf(accounts.EmailTakenError);
  });

  it("open invitations hold places in the plan's member limit", async () => {
    const { businessId } = await mk("starter"); // 2 members: the owner + 1
    await invite(businessId);
    expect(await agent.memberCount(businessId)).toBe(2);
    const [b] = await dbm.db.select().from(dbm.businesses).where(orm.eq(dbm.businesses.id, businessId));
    await expect(agent.assertCanAddMember(b)).rejects.toBeInstanceOf(agent.PlanLimitError);
  });

  it("an invitation cannot be accepted once the team is full", async () => {
    const { businessId } = await mk();
    const token = await invite(businessId);
    await dbm.db.update(dbm.businesses).set({ plan: "starter", subscriptionStatus: "active", currentPeriodEnd: new Date(Date.now() + 30 * 86400e3) }).where(orm.eq(dbm.businesses.id, businessId));
    await inv.acceptInvitation(await invite(businessId), "12345678"); // fills the second place
    await expect(inv.acceptInvitation(token, "12345678")).rejects.toBeInstanceOf(inv.TeamFullError);
  });

  it("password reset: unknown email gives nothing; the link sets the password once and signs out everywhere", async () => {
    expect(await pr.createPasswordReset("nobody@t.local")).toBeNull();
    const { userId } = await mk();
    const [u] = await dbm.db.select().from(dbm.users).where(orm.eq(dbm.users.id, userId));
    await dbm.db.insert(dbm.sessions).values({ userId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 86400e3) });
    const older = await pr.createPasswordReset(u.email.toUpperCase());
    const r = await pr.createPasswordReset(u.email);
    expect(r?.user.id).toBe(userId);
    expect(await pr.passwordResetIsValid(older!.token)).toBe(false); // a newer request retires older links
    expect(await pr.passwordResetIsValid(r!.token)).toBe(true);
    await pr.completePasswordReset(r!.token, "uusi-salasana");
    expect(await accounts.checkCredentials(u.email, "uusi-salasana")).toBe(userId);
    expect(await accounts.checkCredentials(u.email, "12345678")).toBeNull();
    expect(await dbm.db.select().from(dbm.sessions).where(orm.eq(dbm.sessions.userId, userId))).toHaveLength(0);
    await expect(pr.completePasswordReset(r!.token, "kolmas-salasana")).rejects.toBeInstanceOf(pr.ResetInvalidError);
  });

  it("an expired reset link does not work", async () => {
    const { userId } = await mk();
    const [u] = await dbm.db.select().from(dbm.users).where(orm.eq(dbm.users.id, userId));
    const r = await pr.createPasswordReset(u.email);
    await dbm.db.update(dbm.passwordResets).set({ expiresAt: new Date(Date.now() - 1000) }).where(orm.eq(dbm.passwordResets.userId, userId));
    expect(await pr.passwordResetIsValid(r!.token)).toBe(false);
    await expect(pr.completePasswordReset(r!.token, "12345678")).rejects.toBeInstanceOf(pr.ResetInvalidError);
  });
});

describe("emails", () => {
  it("an invitation in Finnish: text with the link, HTML with a button and escaped names", () => {
    const link = "https://app.example.fi/invite/abc";
    const m = inviteEmail("fi", { to: "sara@x.fi", name: "Sara", inviter: "Noora", business: "Kampaamo <Kosketus>", link, days: 7 });
    expect(m.subject).toBe("Noora kutsui sinut yrityksen Kampaamo <Kosketus> tiimiin Wakeelakissa");
    expect(m.text).toContain(`\n\n${link}\n\n`);
    expect(m.text).toContain("voimassa 7 päivää");
    expect(m.html).toContain(`href="${link}"`);
    expect(m.html).toContain(">Luo tilini<");
    expect(m.html).toContain("Kampaamo &lt;Kosketus&gt;");
    expect(m.html).not.toContain("<Kosketus>");
  });

  it("a password reset in Arabic is right to left", () => {
    const m = resetEmail("ar", { to: "a@x.fi", name: "منى", link: "https://x/reset/t", minutes: 60 });
    expect(m.html).toContain('dir="rtl"');
    expect(m.text).toContain("60 دقيقة");
  });
});
