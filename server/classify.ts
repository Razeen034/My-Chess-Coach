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

/** The labels that follow from Expected Points lost alone, worst last. */
export type CoreLabel = "Best" | "Excellent" | "Good" | "Inaccuracy" | "Mistake" | "Blunder";

/**
 * Chess.com's ten move labels. Brilliant, Great and Miss also depend on the position and the move before;
 * Book (a move still in opening theory) replaces whichever label the move would otherwise get.
 */
export type Label = CoreLabel | "Brilliant" | "Great" | "Miss" | "Book";

/** The ten labels in Chess.com's summary order, best first. */
export const LABELS: readonly Label[] = ["Brilliant", "Great", "Best", "Excellent", "Good", "Book", "Inaccuracy", "Mistake", "Miss", "Blunder"];

/**
 * Chess.com's published Expected Points lost cutoffs; each band includes its lower bound
 * (so losing exactly 0.10 is a Mistake).
 */
export const LABEL_CUTOFFS: readonly [CoreLabel, number][] = [
  ["Blunder", 0.2],
  ["Mistake", 0.1],
  ["Inaccuracy", 0.05],
  ["Good", 0.02],
];

/** The labels that count as errors: they show the Best Move and are stops for "next error". */
export const ERROR_LABELS: ReadonlySet<Label> = new Set(["Inaccuracy", "Mistake", "Miss", "Blunder"]);

/**
 * Labels a move by the Expected Points it lost. Playing the engine's Best Move is always Best;
 * otherwise a move losing nothing is also Best (an equally good alternative).
 */
export function labelFor(expectedPointsLost: number, playedBestMove: boolean): CoreLabel {
  if (playedBestMove) return "Best";
  // Round away floating-point noise so boundaries are exact (0.1 - 1e-17 is still 0.10).
  const loss = Math.round(expectedPointsLost * 1e6) / 1e6;
  if (loss <= 0) return "Best";
  for (const [label, from] of LABEL_CUTOFFS) if (loss >= from) return label;
  return "Excellent";
}

/**
 * Thresholds for Miss, Great and Brilliant, in Expected Points. Chess.com's rules are unpublished; these
 * approximate its descriptions and get calibrated in #10. A [lenient, strict] pair runs from the lenient
 * value at `lenientRating` and below to the strict one at `strictRating` and above, because Chess.com is
 * more generous with Great and Brilliant for lower-rated players.
 */
export const SPECIAL_LABEL_RULES = {
  lenientRating: 800,
  strictRating: 2000,
  /** Great: the engine's second-best move would lose at least this much. */
  greatRunnerUpLoss: [0.07, 0.1] as const,
  /** Great: before the opponent's last move the mover was losing (below this)... */
  losingBelow: 0.3,
  /** ...and after this move is equal or better (at least this). Also Brilliant's "not worse". */
  equalFrom: 0.45,
  /** Brilliant: near-Best means losing less than this (the Excellent band, widened to Good when lenient). */
  brilliantMaxLoss: [0.05, 0.02] as const,
  /** Brilliant: the opponent can win at least this much material in pawns: a piece, not a pawn. */
  sacrificeAtLeast: 2,
  /**
   * Brilliant: not played from a completely winning position, judged by the plain engine win chance
   * (about +6 pawns) because Expected Points flatten at low ratings: there 0.9 already means +10.
   */
  completelyWinning: 0.9,
};

/** The opponent's labels that hand over a chance worth punishing, so that failing to is a Miss. */
const MISS_SETUPS: ReadonlySet<Label> = new Set(["Mistake", "Blunder"]);

/** What `finalLabel` needs to know about one move, all from the mover's side. */
export type MoveFacts = {
  rating: number;
  /** The label from Expected Points lost alone. */
  base: CoreLabel;
  expectedPointsBefore: number;
  expectedPointsAfter: number;
  expectedPointsLost: number;
  /** The plain engine win chance (no rating, 0–1) before the move, for "completely winning". */
  engineWinBefore: number;
  /**
   * Expected Points the engine's second-best move would lose, when the mover played the engine's top
   * move and a second line is stored for the position; otherwise null.
   */
  runnerUpLost: number | null;
  /**
   * The opponent's move just before: its final label (so a Miss shows as Miss), and the mover's Expected
   * Points before it. Null on the first move.
   */
  opponentMove: { label: Label; moverExpectedPointsBefore: number } | null;
  /**
   * Material (pawns) the opponent can win by exchanges after the move, net of anything it captured.
   * A function, so the exchange search runs only for moves that meet Brilliant's other conditions.
   */
  materialGivenUp: () => number;
  /** The move takes back on the square where the opponent just captured. */
  recapture: boolean;
};

/** The move's label: Brilliant, Great or Miss where their rules apply, otherwise the core label. */
export function finalLabel(f: MoveFacts, rules = SPECIAL_LABEL_RULES): Label {
  const at = ([lenient, strict]: readonly [number, number]) => {
    const t = (f.rating - rules.lenientRating) / (rules.strictRating - rules.lenientRating);
    return lenient + (strict - lenient) * Math.min(1, Math.max(0, t));
  };

  // Miss: an error right after the opponent's Mistake or Blunder, failing to punish it. Checked against
  // Chess.com on a real game: an error after the opponent's Inaccuracy, or after their own Miss, is not
  // a Miss there, and neither how much is given back nor where the move leaves the mover matters.
  if (
    ERROR_LABELS.has(f.base) &&
    f.opponentMove &&
    MISS_SETUPS.has(f.opponentMove.label) &&
    f.expectedPointsBefore > f.opponentMove.moverExpectedPointsBefore
  )
    return "Miss";

  const nearBest = f.base === "Best" || f.expectedPointsLost < at(rules.brilliantMaxLoss);
  if (
    nearBest &&
    f.expectedPointsAfter >= rules.equalFrom &&
    f.engineWinBefore < rules.completelyWinning &&
    f.materialGivenUp() >= rules.sacrificeAtLeast
  )
    return "Brilliant";

  // Great is for moves that are hard to find; taking back a piece just captured never is, even when
  // it's the only good move (Chess.com calls those Best).
  if (f.base === "Best" && !f.recapture) {
    if (f.runnerUpLost !== null && f.runnerUpLost >= at(rules.greatRunnerUpLoss)) return "Great";
    if (
      f.opponentMove &&
      f.opponentMove.moverExpectedPointsBefore < rules.losingBelow &&
      f.expectedPointsAfter >= rules.equalFrom
    )
      return "Great";
  }
  return f.base;
}
