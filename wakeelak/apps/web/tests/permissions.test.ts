import { describe, expect, it } from "vitest";
import { assignableRoles, can, canManageMember } from "@/lib/permissions";

describe("صلاحيات الأدوار", () => {
  it("الموظف يرى اللوحة فقط ولا يعدّل شيئاً", () => {
    expect(can("staff", "dashboard:view")).toBe(true);
    expect(can("staff", "settings:edit")).toBe(false);
    expect(can("staff", "services:manage")).toBe(false);
    expect(can("staff", "team:manage")).toBe(false);
  });

  it("المدير يدير الإعدادات والفريق لكن لا يدير الاشتراك", () => {
    expect(can("admin", "settings:edit")).toBe(true);
    expect(can("admin", "team:manage")).toBe(true);
    expect(can("admin", "billing:manage")).toBe(false);
    expect(can("owner", "billing:manage")).toBe(true);
  });

  it("لا أحد يمنح دور المالك، والمدير يمنح دور موظف فقط", () => {
    expect(assignableRoles("owner")).toEqual(["admin", "staff"]);
    expect(assignableRoles("admin")).toEqual(["staff"]);
    expect(assignableRoles("staff")).toEqual([]);
  });

  it("إدارة الأعضاء", () => {
    const owner = { id: "o", role: "owner" as const };
    const admin = { id: "a", role: "admin" as const };
    const admin2 = { id: "a2", role: "admin" as const };
    const staff = { id: "s", role: "staff" as const };
    expect(canManageMember(owner, admin)).toBe(true);
    expect(canManageMember(owner, owner)).toBe(false); // لا يعدّل نفسه
    expect(canManageMember(admin, staff)).toBe(true);
    expect(canManageMember(admin, admin2)).toBe(false); // المدير لا يدير مديراً آخر
    expect(canManageMember(admin, owner)).toBe(false);
    expect(canManageMember(staff, staff)).toBe(false);
  });
});
