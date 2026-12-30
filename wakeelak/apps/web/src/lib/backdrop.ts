/** The hologram behind the platform: the colors an owner can pick, and the name shown when there is none. */
export const BACKDROPS = ["cyan", "violet", "emerald", "gold", "off"] as const;
export type Backdrop = (typeof BACKDROPS)[number];
export type HoloTheme = Exclude<Backdrop, "off">;

export const HOLO_THEMES: Record<HoloTheme, { p: string; s: string; t: string; mid: string; edge: string; core: string }> = {
  cyan: { p: "#42eaff", s: "#d65bff", t: "#5d84ff", mid: "#0e2a50", edge: "#01040a", core: "#1a4b82" },
  violet: { p: "#e070ff", s: "#ff4fd8", t: "#7b80ff", mid: "#2c1250", edge: "#04010a", core: "#531e80" },
  emerald: { p: "#00ffc3", s: "#00cfff", t: "#59ff88", mid: "#07382c", edge: "#010806", core: "#0c5944" },
  gold: { p: "#ffbe3b", s: "#ff6a3d", t: "#ffe47a", mid: "#40270a", edge: "#080401", core: "#78420c" },
};

export const DEFAULT_ASSISTANT_NAME = "AI";
export const ASSISTANT_NAME_MAX = 20;

export function holoTheme(value: string): HoloTheme | null {
  return value !== "off" && Object.hasOwn(HOLO_THEMES, value) ? (value as HoloTheme) : null;
}
