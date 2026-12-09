import type { Score } from "./engine.ts";

/**
 * Expected Points: a player's chance of scoring from a position (1 = always winning, 0 = always losing),
 * from the engine evaluation and the player's rating.
 *
 * Chess.com's formula is unpublished; this approximates it with a logistic curve over centipawns whose
 * steepness grows with rating: a stronger player converts the same advantage more reliably, so for them a
 * given evaluation is worth more. The constants are tunable and get calibrated against Chess.com's own
 * accuracy figures.
 */
export const EXPECTED_POINTS_MODEL = {
  /** Steepness at the reference rating (Lichess's published constant, calibrated near 1500–2000). */
  k: 0.00368208,
  referenceRating: 1500,
  /** How strongly steepness follows rating: k × (rating / reference) ^ exponent. */
  ratingExponent: 0.5,
  /** Ratings are clamped to this range before scaling. */
  minRating: 100,
  maxRating: 3200,
};

export function expectedPoints(score: Score, rating: number, model = EXPECTED_POINTS_MODEL): number {
  if ("mate" in score) return score.mate > 0 ? 1 : 0;
  const r = Math.min(Math.max(rating, model.minRating), model.maxRating);
  const k = model.k * Math.pow(r / model.referenceRating, model.ratingExponent);
  return 1 / (1 + Math.exp(-k * score.cp));
}

/** The same score seen from the other side. */
export function flip(score: Score): Score {
  return "mate" in score ? { mate: -score.mate } : { cp: -score.cp };
}

/** The core move labels, worst last. Book, Miss, Great and Brilliant come in later tickets. */
export type Label = "Best" | "Excellent" | "Good" | "Inaccuracy" | "Mistake" | "Blunder";

/**
 * Chess.com's published Expected Points lost cutoffs; each band includes its lower bound
 * (so losing exactly 0.10 is a Mistake).
 */
export const LABEL_CUTOFFS: readonly [Label, number][] = [
  ["Blunder", 0.2],
  ["Mistake", 0.1],
  ["Inaccuracy", 0.05],
  ["Good", 0.02],
];

/** The labels that count as errors: they show the Best Move and are stops for "next error". */
export const ERROR_LABELS: ReadonlySet<Label> = new Set(["Inaccuracy", "Mistake", "Blunder"]);

/**
 * Labels a move by the Expected Points it lost. Playing the engine's Best Move is always Best;
 * otherwise a move losing nothing is also Best (an equally good alternative).
 */
export function labelFor(expectedPointsLost: number, playedBestMove: boolean): Label {
  if (playedBestMove) return "Best";
  // Round away floating-point noise so boundaries are exact (0.1 - 1e-17 is still 0.10).
  const loss = Math.round(expectedPointsLost * 1e6) / 1e6;
  if (loss <= 0) return "Best";
  for (const [label, from] of LABEL_CUTOFFS) if (loss >= from) return label;
  return "Excellent";
}
