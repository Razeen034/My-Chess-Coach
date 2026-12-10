import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { colorTokens } from "./colors.ts";
import { KNIGHT } from "./Logo.tsx";

// The stylesheet's rules: one set of design tokens, every colour defined once, no rule written twice.
const dir = new URL("./", import.meta.url);
const css = readFileSync(new URL("styles.css", dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

/** Top-level rules as [context, selector, body], where context is the enclosing @media (or ""). */
function rules(source: string): [string, string, string][] {
  const out: [string, string, string][] = [];
  const walk = (text: string, context: string) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      for (; j < text.length && depth; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith("@")) walk(body, head);
      else out.push([context, head, body]);
      i = j;
    }
  };
  walk(source, "");
  return out;
}

describe("styles.css", () => {
  it("writes colours only as design tokens (custom properties)", () => {
    const offenders = rules(css).flatMap(([context, selector, body]) =>
      body
        .split(";")
        .map((d) => d.trim())
        .filter((d) => d && !d.startsWith("--") && COLOUR_LITERAL.test(d))
        .map((d) => `${context} ${selector} { ${d} }`.trim()),
    );
    expect(offenders).toEqual([]);
  });

  it("defines each rule once per context", () => {
    const seen = new Map<string, number>();
    for (const [context, selector] of rules(css)) {
      const key = `${context}|${selector.replace(/\s+/g, " ")}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect([...seen].filter(([, n]) => n > 1).map(([k]) => k)).toEqual([]);
  });

  it("takes spacing, font sizes and corner radii from the tokens", () => {
    const SCALED = /^(margin|margin-[a-z]+|padding|padding-[a-z]+|gap|row-gap|column-gap|font-size|border-radius)\s*:\s*(.+)$/;
    // Allowed without a token: 0, auto, inherit, percentages and em-relative values that follow the text.
    const plain = (v: string) => v.split(/\s+/).every((part) => /^(0|auto|inherit|-?\d*\.?\d+(%|em)|var\(--[\w-]+\))$/.test(part));
    const offenders = rules(css).flatMap(([, selector, body]) =>
      body
        .split(";")
        .map((d) => d.trim())
        .filter((d) => !d.startsWith("--"))
        .map((d) => SCALED.exec(d))
        .filter((m): m is RegExpExecArray => m !== null && !plain(m[2]!.trim()))
        .map((m) => `${selector} { ${m[0]} }`),
    );
    expect(offenders).toEqual([]);
  });

  it("defines every colour token once, for light and dark together, so a theme toggle can choose either", () => {
    // Dark mode is chosen by color-scheme (the Mac's, or the toggle's data-theme), not a second set of tokens.
    expect(css).not.toMatch(/@media \(prefers-color-scheme: dark\)/);
    expect(css).toMatch(/:root\[data-theme="dark"\]\s*\{\s*color-scheme: dark;/);
    expect(css).toMatch(/:root\[data-theme="light"\]\s*\{\s*color-scheme: light;/);
    expect(css).toMatch(/--bg: light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\);/);
  });

  it("uses only custom properties that are defined, in the stylesheet or by colors.ts", () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const name of Object.keys(colorTokens())) defined.add(name);
    const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
    expect([...used].filter((u) => !defined.has(u))).toEqual([]);
  });
});

describe("components", () => {
  it("take their colours from tokens, not literals", () => {
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.") && f !== "colors.ts");
    const offenders = files.flatMap((f) =>
      readFileSync(new URL(f, dir), "utf8")
        .split("\n")
        .map((line, i) => [f, i + 1, line.trim()] as const)
        .filter(([, , line]) => COLOUR_LITERAL.test(line)),
    );
    expect(offenders).toEqual([]);
  });
});

describe("favicon", () => {
  it("is the logo: the same knight on the light theme's accent", () => {
    const favicon = readFileSync(new URL("../public/favicon.svg", dir), "utf8");
    // The light side of each light-dark() pair.
    const accent = /--accent:\s*light-dark\((#[0-9a-fA-F]{6}),/.exec(css)![1]!;
    const onAccent = /--on-accent:\s*light-dark\(var\((--[\w-]+)\),/.exec(css)![1]!;
    expect(favicon).toContain(`d="${KNIGHT}"`);
    expect(favicon).toContain(`fill="${accent}"`);
    expect(favicon).toContain(`fill="${colorTokens()[onAccent]}"`);
  });
});

