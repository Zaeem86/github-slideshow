/** The hologram behind the platform: the colors an owner can pick, and the name shown when there is none. */
export const BACKDROPS = ["cyan", "violet", "emerald", "gold", "off"] as const;
export type Backdrop = (typeof BACKDROPS)[number];

/** The dashboard's colours (globals.css has the matching `data-palette` rules). "blue" is the platform's own. */
export const PALETTES = ["blue", "teal", "bluegray", "purple", "gray"] as const;
export type Palette = (typeof PALETTES)[number];
export const paletteOf = (value: string): Palette => PALETTES.find((p) => p === value) ?? "blue";

/** The side bar, the accent and the lighter accent: for the picker and the phone's status bar. */
export const PALETTE_SWATCH: Record<Palette, [string, string, string]> = {
  blue: ["#0b1650", "#1240e0", "#7c9bff"],
  teal: ["#072e33", "#0c7075", "#4fc3c9"],
  bluegray: ["#11212d", "#4a5c6a", "#b4c4cc"],
  purple: ["#2b124c", "#854f6c", "#dfb6b2"],
  gray: ["#232a32", "#57707a", "#c5bac4"],
};

export type HoloTheme = Exclude<Backdrop, "off"> | Exclude<Palette, "blue">;

export const HOLO_THEMES: Record<HoloTheme, { p: string; s: string; t: string; mid: string; edge: string; core: string }> = {
  cyan: { p: "#42eaff", s: "#d65bff", t: "#5d84ff", mid: "#0e2a50", edge: "#01040a", core: "#1a4b82" },
  violet: { p: "#e070ff", s: "#ff4fd8", t: "#7b80ff", mid: "#2c1250", edge: "#04010a", core: "#531e80" },
  emerald: { p: "#00ffc3", s: "#00cfff", t: "#59ff88", mid: "#07382c", edge: "#010806", core: "#0c5944" },
  gold: { p: "#ffbe3b", s: "#ff6a3d", t: "#ffe47a", mid: "#40270a", edge: "#080401", core: "#78420c" },
  teal: { p: "#2fe6ee", s: "#6da5c0", t: "#0f969c", mid: "#072e33", edge: "#05161a", core: "#0c7075" },
  bluegray: { p: "#cfe3ee", s: "#9ba8ab", t: "#7b9bb5", mid: "#253745", edge: "#06141b", core: "#4a5c6a" },
  purple: { p: "#dfb6b2", s: "#c77fb0", t: "#854f6c", mid: "#2b124c", edge: "#190019", core: "#522b5b" },
  gray: { p: "#bfe0ec", s: "#c5bac4", t: "#7b919c", mid: "#2b3a44", edge: "#12161b", core: "#57707a" },
};

export const DEFAULT_ASSISTANT_NAME = "AI";
export const ASSISTANT_NAME_MAX = 20;

/** The hologram to show. "cyan", the default, follows the platform's colour; the others stay as chosen. */
export function holoTheme(value: string, palette = "blue"): HoloTheme | null {
  const chosen = BACKDROPS.find((b) => b === value);
  if (!chosen || chosen === "off") return null;
  const own = paletteOf(palette);
  return chosen === "cyan" && own !== "blue" ? own : chosen;
}
