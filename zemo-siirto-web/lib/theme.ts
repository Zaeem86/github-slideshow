// Lunar (dark) / Solar (light) theme: one choice for the whole site, remembered on this device.
// null = never switched: every page keeps its own look (home and portals light, driver app dark).
import { useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-boot";

export type Theme = "dark" | "light";
let mem: Theme | null = null;

const read = (): Theme | null => {
  try { const v = localStorage.getItem(KEY); return v === "dark" || v === "light" ? v : mem; } catch { return mem; }
};

export const themeStore = {
  subscribe(cb: () => void) {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      const v = read(); if (v) document.documentElement.dataset.theme = v;
      cb();
    };
    window.addEventListener("zemo-theme", cb); window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("zemo-theme", cb); window.removeEventListener("storage", onStorage); };
  },
  get: read,
  server: (): Theme | null => null,
  set(v: Theme) {
    mem = v;
    try { localStorage.setItem(KEY, v); } catch { /* storage blocked: keep it for this visit */ }
    document.documentElement.dataset.theme = v;
    window.dispatchEvent(new Event("zemo-theme"));
  }
};

/** The theme a page shows: the saved choice, or the page's own default. */
export function useTheme(pageDefault: Theme): Theme {
  return useSyncExternalStore(themeStore.subscribe, themeStore.get, themeStore.server) ?? pageDefault;
}
