import { Chess } from "chess.js";
import type { Score } from "./engine.ts";

/** One position of a game, before the move played from it (if any). */
export type GamePosition = {
  fen: string;
  /** Cache key: the FEN without move counters, so transpositions share an evaluation. */
  key: string;
  /** The move played from here in UCI form; null for the final position. */
  played: string | null;
  /** Set when no move is possible here: the engine is not needed. */
  terminal: "checkmate" | "stalemate" | null;
};

export function positionKey(fen: string): string {
  return fen.split(" ").slice(0, 4).join(" ");
}

/** Every position of a PGN game, from the start to after the last move. */
export function gamePositions(pgn: string): GamePosition[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });
  const out: GamePosition[] = history.map((m) => ({
    fen: m.before,
    key: positionKey(m.before),
    played: m.lan,
    terminal: null,
  }));
  const finalFen = chess.fen();
  out.push({
    fen: finalFen,
    key: positionKey(finalFen),
    played: null,
    terminal: chess.isCheckmate() ? "checkmate" : chess.isStalemate() ? "stalemate" : null,
  });
  return out;
}

/** A quick count of half-moves in a PGN, for estimates. Ignores headers, comments and move numbers. */
export function countPlies(pgn: string): number {
  const body = pgn
    .replace(/^\[.*\]\s*$/gm, "")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\([^)]*\)/g, " ");
  return body
    .split(/\s+/)
    .filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\$\d+$/.test(t)).length;
}

/**
 * The chance of scoring from a position for the side to move, 0–1.
 * A logistic curve over centipawns (Lichess's published constant). Rating adjustment and
 * Chess.com calibration are tuned in the move-classification ticket.
 */
export function winChance(score: Score): number {
  if ("mate" in score) return score.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * score.cp));
}
