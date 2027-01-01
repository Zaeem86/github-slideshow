/**
 * Rights over the platform itself (not over a business). The owner is the first account that signed up and may
 * do everything; an assistant sees the list of businesses and does only what the owner ticked.
 */
export const PLATFORM_PERMISSIONS = ["subscriptions", "suspend", "feedback", "support"] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export type PlatformAccess = { owner: boolean; permissions: PlatformPermission[] };

export const knownPermissions = (list: readonly string[]) => PLATFORM_PERMISSIONS.filter((p) => list.includes(p));

export function platformCan(access: PlatformAccess | null, permission: PlatformPermission) {
  return !!access && (access.owner || access.permissions.includes(permission));
}
