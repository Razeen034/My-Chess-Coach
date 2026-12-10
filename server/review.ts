import { Chess, type Square } from "chess.js";
import type { Db } from "./db.ts";
import type { AnalysisService, GameAnalysisStatus } from "./analysis.ts";
import type { Evaluation, Score } from "./engine.ts";
import { gamePositions, winChance, type GamePosition } from "./positions.ts";
import { ERROR_LABELS, LABELS, expectedPoints, finalLabel, flip, labelFor, type Label } from "./classify.ts";
import { gameAccuracy } from "./accuracy.ts";
import { materialGivenUp } from "./sacrifice.ts";
import type { Opening, OpeningBook } from "./openings.ts";
import { findReason, type Reason } from "./reasons.ts";

export type ReviewedMove = {
  /** 1-based half-move number. */
  ply: number;
  /** Full-move number as printed ("12" for 12. or 12...). */
  moveNumber: number;
  colour: "white" | "black";
  /** True when the Player made this move. */
  byPlayer: boolean;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  /** Book for moves still in opening theory (as on Chess.com, instead of a quality label). */
  label: Label;
  /** The mover's Expected Points before and after the move, and the difference (≥ 0). */
  expectedPointsBefore: number;
  expectedPointsAfter: number;
  expectedPointsLost: number;
  /** The engine's Best Move from the position before; present only on the Player's errors. */
  bestMove: { uci: string; san: string } | null;
  /** Why the move was an error, from built-in rules; present only on the Player's errors. */
  reason: Reason | null;
  /** A Book move: still following opening theory (every move so far, including this one, is in the book). */
  book: boolean;
  /** On Book moves, the opening reached so far (the latest named line along the game). */
  opening: Opening | null;
  /** The stored evaluation of the position after the move, from White's side, for the evaluation bar. */
  whiteScoreAfter: Score;
  /** Plain engine win chance for White after the move, 0–100 (no rating adjustment). */
  whiteWinAfter: number;
};

export type GameReview = {
  game: {
    url: string;
    endTime: number;
    colour: "white" | "black";
    opponent: string;
    playerRating: number;
    opponentRating: number;
    result: "win" | "loss" | "draw";
    timeControl: string;
  };
  startFen: string;
  /** The starting position's evaluation for the evaluation bar. */
  startWhiteScore: Score;
  startWhiteWin: number;
  moves: ReviewedMove[];
  /** Plies of the Player's Inaccuracies, Mistakes and Blunders, in order: the stops for "next error". */
  playerErrors: number[];
  /** The deepest named opening the game reached while in Book. */
  opening: Opening | null;
  /** The ply of the first move that left opening theory; null if the game never left it (or was never in it). */
  leftBookAt: number | null;
  summary: GameSummary;
};

type Sides<T> = { white: T; black: T };

export type GameSummary = {
  /** Our accuracy for each side (0–100); null for a side that made no moves. */
  accuracy: Sides<number | null>;
  /** Chess.com's own accuracy, when the Imported Game has it. */
  chessComAccuracy: Sides<number> | null;
  /** Moves by label, for the Player and the opponent. */
  counts: { player: Record<Label, number>; opponent: Record<Label, number> };
};

/** What the game list shows for an analysed game, all from the Player's side. */
export type GameListSummary = {
  blunders: number;
  mistakes: number;
  misses: number;
  accuracy: number | null;
  chessComAccuracy: number | null;
  /** The deepest named opening the game reached while in Book; null if it never was. */
  opening: string | null;
};

export type ReviewResult =
  | { ready: true; review: GameReview }
  | { ready: false; analysis: GameAnalysisStatus };

/** Builds the Game Review of an analysed Imported Game from the stored analysis. */
export function buildReview(db: Db, analysis: AnalysisService, url: string, book: OpeningBook): ReviewResult | null {
  const row = db
    .prepare(
      `SELECT url, end_time, colour, opponent, player_rating, opponent_rating, result, time_control, pgn,
              accuracy_white, accuracy_black
       FROM imported_games WHERE url = ?`,
    )
    .get(url) as Record<string, unknown> | undefined;
  if (!row) return null;

  const status = analysis.gameStatus(url);
  if (status !== "done") return { ready: false, analysis: status };

  const positions = gamePositions(row.pgn as string);
  const evals = new Map<string, Evaluation>();
  for (const p of positions) {
    if (p.terminal) continue;
    // The deepest stored evaluation: pass 2 where it ran, pass 1 otherwise.
    const ev = analysis.cached(p.key, 1, 0);
    if (!ev) return { ready: false, analysis: "queued" }; // should not happen for a done game
    evals.set(p.key, ev);
  }

  const playerColour = row.colour as "white" | "black";
  const ratings = {
    [playerColour]: row.player_rating as number,
    [playerColour === "white" ? "black" : "white"]: row.opponent_rating as number,
  } as Record<"white" | "black", number>;

  const moves: ReviewedMove[] = [];
  let inBook = true;
  let opening: Opening | null = null;
  let leftBookAt: number | null = null;
  let previousLabel: Label | null = null;
  for (let i = 0; i + 1 < positions.length; i++) {
    const before = positions[i]!;
    const after = positions[i + 1]!;
    const colour = before.fen.split(" ")[1] === "w" ? "white" : "black";
    const rating = ratings[colour];
    const beforeEval = evals.get(before.key)!;
    const best = beforeEval.lines[0]!;

    const epBefore = expectedPoints(best.score, rating);
    const epAfter = expectedPoints(flip(scoreToMove(after, evals)), rating);
    const lost = Math.max(0, epBefore - epAfter);
    const playedBest = before.played === best.move;
    const afterScore = scoreToMove(after, evals);
    const whiteAfter = colour === "white" ? flip(afterScore) : afterScore;
    const core = labelFor(lost, playedBest);
    const isBook = inBook && book.isBook(after.key);
    const label: Label = isBook ? "Book" : finalLabel({
      rating,
      base: core,
      expectedPointsBefore: epBefore,
      expectedPointsAfter: epAfter,
      expectedPointsLost: lost,
      engineWinBefore: winChance(best.score),
      runnerUpLost: runnerUpLost(analysis, before, rating),
      opponentMove: previousLabel
        ? {
            label: previousLabel,
            moverExpectedPointsBefore: expectedPoints(flip(evals.get(positions[i - 1]!.key)!.lines[0]!.score), rating),
          }
        : null,
      materialGivenUp: () => materialGivenUp(before.fen, before.played!),
      recapture: i > 0 && isRecapture(positions[i - 1]!, before),
    });
    previousLabel = label;
    const byPlayer = colour === playerColour;
    if (isBook) opening = book.nameAt(after.key) ?? opening;
    else if (inBook) {
      inBook = false;
      leftBookAt = i + 1;
    }

    const playerError = byPlayer && ERROR_LABELS.has(label);
    moves.push({
      ply: i + 1,
      moveNumber: Number(before.fen.split(" ")[5]),
      colour,
      byPlayer,
      san: sanOf(before.fen, before.played!),
      uci: before.played!,
      fenBefore: before.fen,
      fenAfter: after.fen,
      label,
      expectedPointsBefore: round(epBefore),
      expectedPointsAfter: round(epAfter),
      expectedPointsLost: round(lost),
      bestMove: playerError ? { uci: best.move, san: sanOf(before.fen, best.move) } : null,
      reason: playerError
        ? findReason({
            fen: before.fen,
            played: before.played!,
            best,
            reply: after.terminal ? null : evals.get(after.key)!.lines[0]!,
            expectedPointsBefore: epBefore,
            expectedPointsAfter: epAfter,
            label,
            opponentMove: i > 0 ? { san: moves[i - 1]!.san, label: moves[i - 1]!.label } : null,
          })
        : null,
      whiteScoreAfter: whiteAfter,
      whiteWinAfter: Math.round(winChance(whiteAfter) * 1000) / 10,
      book: isBook,
      opening: isBook ? opening : null,
    });
  }

  const start = startEval(positions[0]!, evals);
  const counts = (byPlayer: boolean) => {
    const c = Object.fromEntries(LABELS.map((l) => [l, 0])) as Record<Label, number>;
    for (const m of moves) if (m.byPlayer === byPlayer) c[m.label]++;
    return c;
  };
  const summary: GameSummary = {
    accuracy: gameAccuracy(
      [start.startWhiteWin, ...moves.map((m) => m.whiteWinAfter)],
      positions[0]!.fen.split(" ")[1] === "w" ? "white" : "black",
    ),
    // Chess.com stores two decimals but shows one, cut rather than rounded (44.47 shows as 44.4).
    chessComAccuracy:
      row.accuracy_white === null
        ? null
        : { white: cutToTenth(row.accuracy_white as number), black: cutToTenth(row.accuracy_black as number) },
    counts: { player: counts(true), opponent: counts(false) },
  };

  return {
    ready: true,
    review: {
      game: {
        url: row.url as string,
        endTime: row.end_time as number,
        colour: playerColour,
        opponent: row.opponent as string,
        playerRating: row.player_rating as number,
        opponentRating: row.opponent_rating as number,
        result: row.result as "win" | "loss" | "draw",
        timeControl: row.time_control as string,
      },
      startFen: positions[0]!.fen,
      ...start,
      moves,
      opening,
      leftBookAt,
      playerErrors: moves.filter((m) => m.byPlayer && ERROR_LABELS.has(m.label)).map((m) => m.ply),
      summary,
    },
  };
}

/** The game list's line for an analysed game. */
export function listSummary(review: GameReview): GameListSummary {
  const { counts, accuracy, chessComAccuracy } = review.summary;
  const side = review.game.colour;
  return {
    blunders: counts.player.Blunder,
    mistakes: counts.player.Mistake,
    misses: counts.player.Miss,
    accuracy: accuracy[side],
    chessComAccuracy: chessComAccuracy?.[side] ?? null,
    opening: review.opening?.name ?? null,
  };
}

/**
 * Expected Points the engine's second-best move would lose, when the move played was the engine's top
 * move and a second line is stored (deep checks around errors, and positions opened in Game Review).
 */
function runnerUpLost(analysis: AnalysisService, p: GamePosition, rating: number): number | null {
  const ev = analysis.cached(p.key, 2, 0);
  const [top, second] = ev?.lines ?? [];
  if (!top || !second || top.move !== p.played) return null;
  return Math.max(0, expectedPoints(top.score, rating) - expectedPoints(second.score, rating));
}

/** Whether the move played from `p` captures on the square where the move before it (from `prev`) captured. */
function isRecapture(prev: GamePosition, p: GamePosition): boolean {
  const square = prev.played!.slice(2, 4);
  if (p.played!.slice(2, 4) !== square) return false;
  // The previous move captured if its target square was occupied before it.
  return Boolean(new Chess(prev.fen).get(square as Square));
}

/** The side to move's score in a position; terminal positions need no engine. */
function scoreToMove(p: GamePosition, evals: Map<string, Evaluation>): Score {
  if (p.terminal === "checkmate") return { mate: -1 }; // the side to move has been mated
  if (p.terminal === "stalemate") return { cp: 0 };
  return evals.get(p.key)!.lines[0]!.score;
}

function startEval(p: GamePosition, evals: Map<string, Evaluation>) {
  const s = scoreToMove(p, evals);
  const white = p.fen.split(" ")[1] === "w" ? s : flip(s);
  return { startWhiteScore: white, startWhiteWin: Math.round(winChance(white) * 1000) / 10 };
}

function sanOf(fen: string, uci: string): string {
  const chess = new Chess(fen);
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return move.san;
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;
const cutToTenth = (x: number) => Math.floor(x * 10 + 1e-9) / 10;
