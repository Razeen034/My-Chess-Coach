/**
 * The colour theme: the Mac's own setting (System), or forced Light or Dark. Remembered in this browser
 * (it's a display preference, not a coach setting) and applied to <html> before the app first paints.
 * styles.css defines each colour once with light-dark(), so `data-theme` only has to set color-scheme.
 */
export type Theme = "system" | "light" | "dark";

export const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Also read by the inline script in web/index.html, which applies the theme before the stylesheet paints. */
const KEY = "theme";

type Store = Pick<Storage, "getItem" | "setItem">;
type Root = Pick<HTMLElement, "setAttribute" | "removeAttribute">;

/** The saved theme; System when none is saved, or when the browser won't let the page read storage. */
export function loadTheme(store?: Store): Theme {
  try {
    const saved = (store ?? localStorage).getItem(KEY);
    return THEMES.some((t) => t.value === saved) ? (saved as Theme) : "system";
  } catch {
    return "system";
  }
}

/** Remembers the theme if the browser allows it; the theme still applies for this visit if it doesn't. */
export function saveTheme(theme: Theme, store?: Store) {
  try {
    (store ?? localStorage).setItem(KEY, theme);
  } catch {
    // storage blocked: nothing to remember it in
  }
}

/** The Player picked a theme: it applies at once, then is remembered. */
export function chooseTheme(theme: Theme, store?: Store, root?: Root) {
  applyTheme(theme, root);
  saveTheme(theme, store);
}

export function applyTheme(theme: Theme, root: Root = document.documentElement) {
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}
