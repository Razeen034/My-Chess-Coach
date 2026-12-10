import type { Label } from "../../server/classify.ts";
import { LABELS } from "../../server/classify.ts";
import { contrastRatio } from "./contrast.ts";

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
 * Against the page itself, some label colours are below 3:1 (Inaccuracy's yellow on white; Blunder, Miss and
 * the engine blue on the dark surface). They are never shown alone: every badge, tag dot and graph marker
 * sits beside its label's symbol or name, which is the validator's required relief.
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

/**
 * The lettered result squares in the games list (W, L, D). White letters on each are at least 5:1. Against the
 * dark surface the squares themselves are about 3:1; the letter, not the colour, carries the result.
 */
export const RESULT_COLOR: Record<"win" | "loss" | "draw", string> = {
  win: "#2e7d32",
  loss: "#c62828",
  draw: "#6b6a66",
};

const WHITE = "#ffffff";
const INK = "#1d1c1a";

/** The CSS custom properties this file supplies to the stylesheet, by name. */
export function colorTokens(): Record<string, string> {
  const tokens: Record<string, string> = { "--engine": ENGINE_COLOR, "--white": WHITE, "--ink": INK };
  for (const label of LABELS) {
    const key = label.toLowerCase();
    tokens[`--label-${key}`] = LABEL_COLOR[label];
    tokens[`--on-label-${key}`] = textOn(LABEL_COLOR[label]);
  }
  for (const [result, colour] of Object.entries(RESULT_COLOR)) {
    tokens[`--result-${result}`] = colour;
    tokens[`--on-result-${result}`] = textOn(colour);
  }
  return tokens;
}

/** `colorTokens()` as a stylesheet rule. */
export function colorTokenCss(): string {
  return `:root {\n${Object.entries(colorTokens())
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n")}\n}`;
}

/**
 * Puts `colorTokens()` on the page as a stylesheet placed before styles.css, so styles.css can still
 * override any of them (for example in a dark-mode rule).
 */
export function applyColorTokens() {
  const style = document.createElement("style");
  style.dataset.source = "colors.ts";
  style.textContent = colorTokenCss();
  document.head.prepend(style);
}

/** The text colour (white or near-black ink) that reads best on `background`. */
export function textOn(background: string): string {
  return contrastRatio(WHITE, background) >= contrastRatio(INK, background) ? WHITE : INK;
}
