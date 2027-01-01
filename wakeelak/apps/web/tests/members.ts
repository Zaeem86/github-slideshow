import type { Role } from "@wakeelak/db";

/** Adds a team member the way the app does: an invitation, accepted with a password. Import after the test database is set. */
export async function addMember(businessId: string, m: { name: string; email: string; password: string; role: Role }) {
  const inv = await import("@/lib/data/invites");
  const token = await inv.createInvitation(businessId, { name: m.name, email: m.email, role: m.role, locale: "fi" }, null);
  return inv.acceptInvitation(token, m.password);
}
