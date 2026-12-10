import { Chess, type Square } from "chess.js";
import type { Line } from "./engine.ts";
import type { Label } from "./classify.ts";
import { VALUE, exchange } from "./sacrifice.ts";

/**
 * Why one of the Player's moves was an error, as structured facts worked out by fixed rules from the
 * position, the move played, and the engine's lines. No language model is involved: each fact carries
 * its own template sentence. The facts are also the seed for Weakness tagging in Training.
 */
export type Fact = { text: string } & (
  /** The move left one of the Player's pieces where the opponent's reply wins it. */
  | { kind: "hangingPiece"; piece: PieceName; square: Square; capture: string }
  /** The opponent already threatened to win this piece, the move did nothing about it, and the reply wins it. */
  | { kind: "ignoredThreat"; piece: PieceName; square: Square; capture: string }
  /** The Best Move captured a piece that could be won by exchange (taken for free when `undefended`), and the move played didn't. */
  | { kind: "missedCapture"; piece: PieceName; square: Square; move: string; undefended: boolean }
  /** The Best Move attacked two or more of the opponent's pieces at once, and its line wins material. */
  | { kind: "missedFork"; move: string; targets: { piece: PieceName; square: Square }[] }
  /** A Miss: the opponent's previous move was an error that allowed `move` (the Best Move), and the move played let it go. */
  | { kind: "missedPunishment"; opponentMove: string; opponentLabel: Label; move: string }
  /** The Best Move started a forced checkmate in `inMoves` moves; `line` is the engine's mating line. */
  | { kind: "missedMate"; inMoves: number; line: string[] }
  /**
   * The opponent's best line after the move wins `pawns` worth of material in all, at least a pawn more than
   * the Best Move's line would have lost.
   */
  | { kind: "materialLost"; pawns: number; line: string[] }
  /** No rule named the problem: the move made the position worse, from `expectedPointsBefore` to `expectedPointsAfter`. */
  | { kind: "positionWorse"; expectedPointsBefore: number; expectedPointsAfter: number }
  /** The move lets the opponent force checkmate in `inMoves` of their moves; `line` is the engine's mating line. */
  | { kind: "allowedMate"; inMoves: number; line: string[] }
);

export type Reason = { facts: Fact[] };

type FactOf<K extends Fact["kind"]> = Extract<Fact, { kind: K }>;

export type PieceName = "pawn" | "knight" | "bishop" | "rook" | "queen" | "king";

export type ReasonInput = {
  /** The position before the move, the Player to move. */
  fen: string;
  /** The move played, in UCI form. */
  played: string;
  /** The engine's top line from `fen`. */
  best: Line;
  /** The engine's top line from the position after the move played: the opponent's best reply. Null when the game ended. */
  reply: Line | null;
  /** The Player's Expected Points before and after the move. */
  expectedPointsBefore: number;
  expectedPointsAfter: number;
  /** The move's label. */
  label: Label;
  /** The opponent's move just before, in SAN, with its label; null on the game's first move. */
  opponentMove: { san: string; label: Label } | null;
};

const NAME: Record<string, PieceName> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** The reason for one of the Player's errors. */
export function findReason(input: ReasonInput): Reason {
  const facts: Fact[] = [];
  const punishment = missedPunishment(input);
  if (punishment) facts.push(punishment);
  const missedMateFact = missedMate(input);
  if (missedMateFact) facts.push(missedMateFact);
  const allowedMateFact = allowedMate(input);
  if (allowedMateFact) facts.push(allowedMateFact);
  const lost = pieceLost(input);
  if (lost) facts.push(lost);
  // Material lost is the fallback for a reply that wins material in a way the facts above don't name.
  const material = allowedMateFact || lost ? null : materialLost(input);
  if (material) facts.push(material);
  // A missed mate says all there is to say about what the Best Move would have won.
  if (!missedMateFact) {
    const fork = missedFork(input);
    if (fork) facts.push(fork);
    const capture = missedCapture(input);
    if (capture && capture.move !== fork?.move) facts.push(capture); // a fork by capture is one fact
  }
  if (facts.length === 0) facts.push(positionWorse(input));
  return { facts };
}

function positionWorse({ expectedPointsBefore, expectedPointsAfter }: ReasonInput): Fact {
  const [before, after] = [expectedPointsBefore, expectedPointsAfter].map((x) => Math.round(x * 100) / 100) as [number, number];
  return {
    kind: "positionWorse",
    expectedPointsBefore: before,
    expectedPointsAfter: after,
    text: `This move makes your position worse: your Expected Points drop from ${before.toFixed(2)} to ${after.toFixed(2)}.`,
  };
}

/**
 * A piece the opponent's best reply wins: it captures the piece, and the capture wins material by static
 * exchange. If the opponent could already win as much there before the move, it was an ignored threat;
 * otherwise the move left the piece hanging.
 */
function pieceLost({ fen, played, reply }: ReasonInput): Fact | null {
  const capture = replyCapture(fen, played, reply);
  if (!capture) return null;
  const { after, square, san, taken } = capture;
  // A piece that just captured on this square only loses what the trade doesn't pay back.
  const gain = exchange(after, square) - (played.slice(2, 4) === square ? taken : 0);
  if (gain < 1) return null;
  const piece = NAME[after.get(square)!.type]!;
  if (opponentGainBefore(fen, square) >= gain) {
    const text = `Your opponent was threatening ${san}, winning your ${piece} on ${square}, and this move didn't deal with it.`;
    return { kind: "ignoredThreat", piece, square, capture: san, text };
  }
  return { kind: "hangingPiece", piece, square, capture: san, text: `Your ${piece} on ${square} is left hanging: ${san} wins it.` };
}

/** For a Miss: the opponent's error and the Best Move that would have punished it. */
function missedPunishment({ fen, best, label, opponentMove }: ReasonInput): Fact | null {
  if (label !== "Miss" || !opponentMove) return null;
  const move = new Chess(fen).move(uciMove(best.move)).san;
  const error = opponentMove.label.toLowerCase();
  const article = /^[aeiou]/.test(error) ? "an" : "a";
  return {
    kind: "missedPunishment",
    opponentMove: opponentMove.san,
    opponentLabel: opponentMove.label,
    move,
    text: `Your opponent's ${opponentMove.san} was ${article} ${error}: it allowed ${move}, and this move let the chance go.`,
  };
}

/** A forced checkmate the Best Move started, when the move played doesn't keep one going. */
function missedMate({ fen, played, best, reply }: ReasonInput): Fact | null {
  if (!("mate" in best.score) || best.score.mate <= 0) return null;
  if (played === best.move || (reply && "mate" in reply.score && reply.score.mate < 0)) return null;
  const inMoves = best.score.mate;
  const line = sanLine(fen, best.pv.slice(0, 2 * inMoves - 1));
  const text =
    inMoves === 1 ? `You had checkmate in one move: ${line[0]}.` : `You had a forced checkmate in ${inMoves} moves, starting with ${line[0]}.`;
  return { kind: "missedMate", inMoves, line, text };
}

/** Material the opponent's best line wins after the move, beyond what the Best Move's line gives up. */
function materialLost({ fen, played, best, reply }: ReasonInput): Fact | null {
  if (!reply) return null;
  const change = materialChange(fen, [played, ...reply.pv]);
  if (change > -1 || change > materialChange(fen, best.pv) - 1) return null;
  const after = new Chess(fen);
  play(after, played);
  const line = sanLine(after.fen(), reply.pv.slice(0, 8));
  const pawns = -change;
  const text = `After your opponent's best reply, ${line[0]}, you lose material worth ${pawns} pawn${pawns === 1 ? "" : "s"}.`;
  return { kind: "materialLost", pawns, line, text };
}

/** A forced checkmate for the opponent after the move, when there wasn't one before it. */
function allowedMate({ fen, played, best, reply }: ReasonInput): Fact | null {
  if (!reply || !("mate" in reply.score) || reply.score.mate <= 0) return null;
  if ("mate" in best.score && best.score.mate < 0) return null; // the mate was coming whatever the Player did
  const inMoves = reply.score.mate;
  const after = new Chess(fen);
  play(after, played);
  const line = sanLine(after.fen(), reply.pv.slice(0, 2 * inMoves - 1));
  const text =
    inMoves === 1
      ? `This lets your opponent checkmate you in one move: ${line[0]}.`
      : `This lets your opponent force checkmate in ${inMoves} moves, starting with ${line[0]}.`;
  return { kind: "allowedMate", inMoves, line, text };
}

/** A capture by the Best Move that wins material once the exchange on that square is over, when the move played took something else or nothing. */
function missedCapture({ fen, played, best }: ReasonInput): FactOf<"missedCapture"> | null {
  const square = best.move.slice(2, 4) as Square;
  if (played.slice(2, 4) === square) return null;
  const chess = new Chess(fen);
  const target = chess.get(square);
  if (!target || target.color === chess.turn()) return null;
  const undefended = chess.attackers(square, target.color).length === 0;
  // What the Best Move itself nets: the piece taken, less what the opponent wins back on that square.
  const move = play(chess, best.move);
  const net = VALUE[target.type]! - exchange(chess, square);
  if (net < 1) return null;
  const piece = NAME[target.type]!;
  const text = undefended
    ? `You could have taken the undefended ${piece} on ${square} with ${move.san}.`
    : net >= VALUE[target.type]!
      ? `You could have won the ${piece} on ${square} with ${move.san}.`
      : `You could have won material by taking the ${piece} on ${square} with ${move.san}.`;
  return { kind: "missedCapture", piece, square, move: move.san, undefended, text };
}

/**
 * A fork the Best Move made: after it, the piece moved attacks at least two of the opponent's pieces (not
 * pawns) that it could profitably take (the king, anything worth more than itself, or anything undefended), it can't
 * simply be taken for profit itself, and the engine's line goes on to win material.
 */
function missedFork({ fen, played, best }: ReasonInput): FactOf<"missedFork"> | null {
  if (played === best.move) return null;
  const chess = new Chess(fen);
  const us = chess.turn();
  const move = play(chess, best.move);
  const forker = VALUE[move.promotion ?? move.piece]!;
  const targets: { piece: PieceName; square: Square }[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === us) continue;
      if (!chess.attackers(p.square, us).includes(move.to)) continue;
      if (p.type === "p") continue; // attacking two loose pawns is not what a Player would call a fork
      const worthIt = p.type === "k" || VALUE[p.type]! > forker || chess.attackers(p.square, p.color).length === 0;
      if (worthIt) targets.push({ piece: NAME[p.type]!, square: p.square });
    }
  }
  if (targets.length < 2) return null;
  if (exchange(chess, move.to) > 0) return null; // the forking piece is simply lost
  if (materialChange(fen, best.pv) < 1) return null;
  const names = targets.map((t) => `the ${t.piece} on ${t.square}`);
  const list = names.length === 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return { kind: "missedFork", move: move.san, targets, text: `You missed a fork: ${move.san} attacks ${list} at once.` };
}

/**
 * The material (in pawns) the side to move in `fen` gains along a line of UCI moves, counted where the
 * line ends or after eight plies, whichever is first, but never in the middle of a run of captures.
 */
function materialChange(fen: string, uci: string[]): number {
  const chess = new Chess(fen);
  const us = chess.turn();
  const start = materialFor(chess, us);
  let settled = start;
  for (const [i, m] of uci.entries()) {
    let move;
    try {
      move = play(chess, m);
    } catch {
      break;
    }
    if (!move.captured && !move.promotion) settled = materialFor(chess, us);
    else if (i === uci.length - 1) settled = materialFor(chess, us);
    if (i >= 7 && !move.captured) break;
  }
  return settled - start;
}

/** `side`'s material minus the other side's, in pawns. */
function materialFor(chess: Chess, side: string): number {
  let total = 0;
  for (const row of chess.board()) for (const p of row) if (p) total += (p.color === side ? 1 : -1) * VALUE[p.type]!;
  return total;
}

/**
 * The position after the move played, and the square and SAN of the reply if it captures a piece there,
 * with what the move played itself captured (in pawns).
 */
function replyCapture(fen: string, played: string, reply: Line | null) {
  const first = reply?.pv[0];
  if (!first) return null;
  const after = new Chess(fen);
  const move = play(after, played);
  const square = first.slice(2, 4) as Square;
  if (!after.get(square)) return null;
  const san = new Chess(after.fen()).move(uciMove(first)).san;
  const taken = move.captured ? VALUE[move.captured]! : 0;
  return { after, square, san, taken };
}

/** What the opponent could have won by exchange on `square` had it been their move before the Player's move. */
function opponentGainBefore(fen: string, square: Square): number {
  const fields = fen.split(" ");
  fields[1] = fields[1] === "w" ? "b" : "w";
  fields[3] = "-";
  let chess: Chess;
  try {
    chess = new Chess(fields.join(" "));
  } catch {
    return 0; // the Player was in check: no such position
  }
  const piece = chess.get(square);
  if (!piece || piece.color === chess.turn()) return 0;
  return exchange(chess, square);
}

/** A line of UCI moves from `fen` in SAN, stopping at the first move that isn't legal. */
function sanLine(fen: string, uci: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const m of uci) {
    try {
      out.push(play(chess, m).san);
    } catch {
      break;
    }
  }
  return out;
}

function play(chess: Chess, uci: string) {
  return chess.move(uciMove(uci));
}

function uciMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}
