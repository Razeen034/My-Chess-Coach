import type { Label } from "../../server/classify.ts";

/**
 * One colour per meaning, used by arrows, badges, the move list and the legend.
 * Good moves share one green (their symbols ★ ! ✓ tell them apart); errors step from light yellow to
 * dark red, so their severity reads by lightness too, including for colour-blind viewers.
 * Checked with the dataviz palette validator: every pair is clearly distinct in normal and colour-blind vision.
 */
export const ENGINE_COLOR = "#2563c9";
export const GOOD_MOVE_COLOR = "#2e8b3e";

export const LABEL_COLOR: Record<Label, string> = {
  Best: GOOD_MOVE_COLOR,
  Excellent: GOOD_MOVE_COLOR,
  Good: GOOD_MOVE_COLOR,
  Inaccuracy: "#f2c200",
  Mistake: "#e36a0c",
  Blunder: "#a8101c",
};

/** A colour with transparency, for arrows and square tints. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
