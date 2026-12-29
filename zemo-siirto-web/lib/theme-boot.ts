// Shared by the server layout and the client theme store (no React here).
export const THEME_KEY = "zemoTheme";

/** Runs before the page paints, so a saved choice never flashes the other theme. */
export const THEME_BOOT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;
