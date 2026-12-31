import type { T } from "@wakeelak/i18n";
import { PLATFORM_PERMISSIONS, type PlatformPermission } from "@/lib/platform";

export const PERMISSION_KEYS = {
  subscriptions: "pt.p.subscriptions", suspend: "pt.p.suspend", feedback: "pt.p.feedback", support: "pt.p.support",
} as const satisfies Record<PlatformPermission, string>;

/** One tick box per right an assistant may be given. */
export function PermissionBoxes({ t, on, group }: { t: T; on: readonly string[]; group: string }) {
  return (
    <fieldset className="perms">
      <legend>{t("pt.permissions")}</legend>
      {PLATFORM_PERMISSIONS.map((p) => (
        <label key={p} className="agree">
          <input type="checkbox" name="permission" value={p} id={`${group}-${p}`} defaultChecked={on.includes(p)} />
          <span>{t(PERMISSION_KEYS[p])}</span>
        </label>
      ))}
    </fieldset>
  );
}
