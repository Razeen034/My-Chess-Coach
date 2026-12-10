import type { Label } from "../../server/classify.ts";

/**
 * One colour per meaning, used by arrows, badges, the move list and the legend.
 * Good moves share one green (their symbols ★ 👍 ✓ tell them apart); Brilliant is teal and Great lavender,
 * as on Chess.com. Errors step from light yellow to dark red, so their severity reads by lightness too;
 * Miss, a different kind of error, is plum.
 * Checked with the dataviz palette validator in light and dark: each of Brilliant, Great and Miss is clearly
 * distinct from every other colour in normal and colour-blind vision (worst ΔE 10.6 colour-blind, 15.8 normal).
 * Mistake's orange and the good-move green are close for red-blind viewers; the label's symbol and name tell them apart.
 * Book's near-black arrow is also distinct from every colour here.
 */
export const ENGINE_COLOR = "#2563c9";
export const GOOD_MOVE_COLOR = "#2e8b3e";

export const LABEL_COLOR: Record<Label, string> = {
  Brilliant: "#15b6a9",
  Great: "#a48af2",
  Best: GOOD_MOVE_COLOR,
  Excellent: GOOD_MOVE_COLOR,
  Good: GOOD_MOVE_COLOR,
  Inaccuracy: "#f2c200",
  Mistake: "#e36a0c",
  Miss: "#9d538a",
  /** Near-black, as a neutral: theory, not a judgement. Drawn only on the board, so dark mode is fine. */
  Book: "#2f2e2b",
  Blunder: "#a8101c",
};

/** A colour with transparency, for arrows and square tints. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
