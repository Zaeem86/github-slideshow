/**
 * اختبار تكامل على قاعدة بيانات حقيقية: محل لا يستطيع قراءة أو تعديل بيانات محل آخر.
 * يعمل فقط مع TEST_DATABASE_URL (قاعدة فارغة؛ تُطبَّق الترحيلات تلقائياً).
 */
import { addMember } from "./members";
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

const enabled = !!process.env.TEST_DATABASE_URL;

describe.skipIf(!enabled)("عزل بيانات المحلات", () => {
  // استيراد متأخر: وحدة قاعدة البيانات تتطلب DATABASE_URL عند تحميلها
  let accounts: typeof import("@/lib/data/accounts");
  let svc: typeof import("@/lib/data/services");
  let team: typeof import("@/lib/data/team");

  let A: { businessId: string; userId: string };
  let B: { businessId: string; userId: string };
  const mk = (name: string) => accounts.createBusinessWithOwner({
    businessName: name, businessType: "اختبار", timezone: "Asia/Riyadh", ownerName: "مالك", email: `${randomUUID()}@test.local`, password: "12345678",
  });

  beforeAll(async () => {
    const { db } = await import("@wakeelak/db");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    accounts = await import("@/lib/data/accounts");
    svc = await import("@/lib/data/services");
    team = await import("@/lib/data/team");
    await migrate(db, { migrationsFolder: new URL("../../../packages/db/migrations", import.meta.url).pathname });
    A = await mk("محل أ");
    B = await mk("محل ب");
  });

  it("الخدمات: محل ب لا يرى ولا يحذف ولا يوقف خدمات محل أ", async () => {
    await svc.createService(A.businessId, { name: "قص", priceMinor: 6000, durationMin: 30 });
    const [s] = await svc.listServices(A.businessId);
    expect(await svc.listServices(B.businessId)).toHaveLength(0);

    await svc.toggleService(B.businessId, s.id);
    await svc.deleteService(B.businessId, s.id);
    const [still] = await svc.listServices(A.businessId);
    expect(still).toMatchObject({ id: s.id, active: true });
  });

  it("الفريق: محل ب لا يجد ولا يزيل ولا يغيّر دور مالك محل أ", async () => {
    expect(await team.getMember(B.businessId, A.userId)).toBeNull();
    await team.removeMember(B.businessId, A.userId);
    await team.setMemberRole(B.businessId, A.userId, "staff");
    expect(await team.getMember(A.businessId, A.userId)).toMatchObject({ role: "owner" });
  });

  it("البريد فريد على مستوى المنصة بغض النظر عن حالة الأحرف", async () => {
    const email = `${randomUUID()}@test.local`;
    await addMember(A.businessId, { name: "سارة", email, password: "12345678", role: "staff" });
    await expect(addMember(B.businessId, { name: "سارة", email: email.toUpperCase(), password: "12345678", role: "staff" }))
      .rejects.toBeInstanceOf(accounts.EmailTakenError);
  });

  it("الدخول: كلمة مرور خاطئة أو بريد غير موجود يعيدان null", async () => {
    const email = `${randomUUID()}@test.local`;
    await addMember(A.businessId, { name: "ريم", email, password: "correct-pass", role: "staff" });
    expect(await accounts.checkCredentials(email, "correct-pass")).toBeTruthy();
    expect(await accounts.checkCredentials(email, "wrong-pass")).toBeNull();
    expect(await accounts.checkCredentials("nobody@test.local", "x")).toBeNull();
  });
});
