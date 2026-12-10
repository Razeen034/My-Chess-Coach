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

const KEY = "theme";

type Store = Pick<Storage, "getItem" | "setItem">;
type Root = Pick<HTMLElement, "setAttribute" | "removeAttribute">;

export function loadTheme(store: Store = localStorage): Theme {
  const saved = store.getItem(KEY);
  return THEMES.some((t) => t.value === saved) ? (saved as Theme) : "system";
}

export function saveTheme(theme: Theme, store: Store = localStorage) {
  store.setItem(KEY, theme);
}

export function applyTheme(theme: Theme, root: Root = document.documentElement) {
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}
