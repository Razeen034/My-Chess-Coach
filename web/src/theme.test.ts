import { describe, it, expect } from "vitest";
import { applyTheme, chooseTheme, loadTheme, saveTheme, THEMES } from "./theme.ts";

/** A stand-in for localStorage. */
function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}
/** A stand-in for <html>: just its attributes. */
function root() {
  const attrs = new Map<string, string>();
  return {
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
    attrs,
  };
}

describe("theme", () => {
  it("offers System, Light and Dark, System by default", () => {
    expect(THEMES.map((t) => t.label)).toEqual(["System", "Light", "Dark"]);
    expect(loadTheme(storage())).toBe("system");
  });

  it("remembers the Player's choice between visits", () => {
    const s = storage();
    saveTheme("dark", s);
    expect(loadTheme(s)).toBe("dark");
    expect(loadTheme(storage({ theme: "purple" }))).toBe("system"); // anything else falls back
  });

  it("sets the page's colour scheme: forced for Light or Dark, the Mac's own for System", () => {
    const r = root();
    applyTheme("dark", r);
    expect(r.attrs.get("data-theme")).toBe("dark");
    applyTheme("system", r);
    expect(r.attrs.has("data-theme")).toBe(false);
  });

  it("keeps working when the browser won't store anything", () => {
    const blocked = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(loadTheme(blocked)).toBe("system");
    expect(() => saveTheme("dark", blocked)).not.toThrow();
  });

  it("applies a choice at once, and remembers it if it can", () => {
    const r = root();
    const s = storage();
    chooseTheme("light", s, r);
    expect(r.attrs.get("data-theme")).toBe("light");
    expect(loadTheme(s)).toBe("light");
  });
});
