import type { Label } from "../../server/classify.ts";
import { LABELS } from "../../server/classify.ts";

/**
 * One colour per meaning, used by arrows, badges, the move list, the legend and the evaluation graph.
 * This file is the only place these colours are written: `colorTokens()` hands them to the stylesheet as
 * CSS custom properties (`--label-mistake`, `--on-label-mistake`, `--engine`).
 *
 * Good moves share one green (their symbols ★ 👍 ✓ tell them apart); Brilliant is teal and Great lavender,
 * as on Chess.com. Errors step from light yellow to dark red, so their severity reads by lightness too;
 * Miss, a different kind of error, is plum.
 *
 * Checked with the dataviz palette validator (all pairs, Machado 2009 simulation): every pair of the seven
 * badge colours is at least ΔE 7.7 apart for red- and green-blind viewers (the 6–8 band, legal because every
 * label also shows its symbol) and 15 apart in normal vision. The good-move green and Mistake's orange were
 * re-stepped from #2e8b3e and #e36a0c, which were only ΔE 2.9 apart for red-blind viewers. A pair reaching
 * ΔE 8.7 exists, but its green is too light for white badge text (4.45:1); this one keeps 4.8:1.
 * Inaccuracy's yellow is lighter than a chart colour would be; it always carries its "?!" symbol and dark text.
 * On the board, arrows get a dark halo (see `.board` in styles.css): no square colour keeps every arrow
 * readable on its own (the best reached ΔE 14.7 against the green squares).
 */
export const ENGINE_COLOR = "#2563c9";
export const GOOD_MOVE_COLOR = "#2d8152";

export const LABEL_COLOR: Record<Label, string> = {
  Brilliant: "#15b6a9",
  Great: "#a48af2",
  Best: GOOD_MOVE_COLOR,
  Excellent: GOOD_MOVE_COLOR,
  Good: GOOD_MOVE_COLOR,
  Inaccuracy: "#f2c200",
  Mistake: "#e77412",
  Miss: "#9d538a",
  /** Near-black, as a neutral: theory, not a judgement. Drawn as an arrow on the board only. */
  Book: "#2f2e2b",
  Blunder: "#a8101c",
};

const WHITE = "#ffffff";
const INK = "#1d1c1a";

/** The CSS custom properties this file supplies to the stylesheet, by name. */
export function colorTokens(): Record<string, string> {
  const tokens: Record<string, string> = { "--engine": ENGINE_COLOR };
  for (const label of LABELS) {
    const key = label.toLowerCase();
    tokens[`--label-${key}`] = LABEL_COLOR[label];
    tokens[`--on-label-${key}`] = textOn(LABEL_COLOR[label]);
  }
  return tokens;
}

/** Puts `colorTokens()` on the page, so the stylesheet can use them. */
export function applyColorTokens(root: HTMLElement = document.documentElement) {
  for (const [name, value] of Object.entries(colorTokens())) root.style.setProperty(name, value);
}

/** The text colour (white or near-black ink) that reads best on `background`. */
export function textOn(background: string): string {
  return contrastRatio(WHITE, background) >= contrastRatio(INK, background) ? WHITE : INK;
}

/** WCAG contrast ratio between two hex colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
