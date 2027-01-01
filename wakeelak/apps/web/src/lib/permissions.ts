import type { MessageKey } from "@wakeelak/i18n";
import type { Role } from "@wakeelak/db/schema";

/** كل ما يمكن فعله في اللوحة. أي إجراء جديد يُضاف هنا أولاً. */
export type Action =
  | "dashboard:view"
  | "settings:edit"
  | "email:manage"
  | "services:manage"
  | "team:view"
  | "team:manage"
  | "knowledge:manage"
  | "inbox:reply"
  | "calendar:manage"
  | "invoices:manage"
  | "billing:manage"
  | "analytics:view"
  | "account:delete"
  | "support:grant";

const MATRIX: Record<Role, readonly Action[]> = {
  owner: ["dashboard:view", "settings:edit", "email:manage", "services:manage", "team:view", "team:manage", "knowledge:manage", "inbox:reply", "calendar:manage", "invoices:manage", "billing:manage", "analytics:view", "account:delete", "support:grant"],
  admin: ["dashboard:view", "settings:edit", "email:manage", "services:manage", "team:view", "team:manage", "knowledge:manage", "inbox:reply", "calendar:manage", "invoices:manage", "analytics:view"],
  staff: ["dashboard:view", "team:view", "inbox:reply", "calendar:manage"],
};

export function can(role: Role, action: Action): boolean {
  return MATRIX[role].includes(action);
}

/** الأدوار التي يحق لهذا الدور منحها لعضو جديد أو حالي. لا أحد يمنح دور المالك. */
export function assignableRoles(role: Role): Role[] {
  if (role === "owner") return ["admin", "staff"];
  if (role === "admin") return ["staff"];
  return [];
}

/** هل يستطيع actor تعديل أو حذف target؟ لا أحد يعدّل نفسه أو المالك، والمدير يدير الموظفين فقط. */
export function canManageMember(actor: { id: string; role: Role }, target: { id: string; role: Role }): boolean {
  if (actor.id === target.id || target.role === "owner") return false;
  if (actor.role === "owner") return true;
  return actor.role === "admin" && target.role === "staff";
}

export const ROLE_KEYS = { owner: "role.owner", admin: "role.admin", staff: "role.staff" } as const satisfies Record<Role, MessageKey>;
