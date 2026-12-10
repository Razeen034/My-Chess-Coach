import { Chess, type Square } from "chess.js";

/** Piece values in pawns. */
export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * Material (in pawns) the mover gives up with move `uci` from `fen`: what the opponent can then win on
 * any square by an exchange of captures, less what they could already win before the move, and less
 * whatever the move itself captured or promoted to. Zero when nothing is given up. Only legal captures
 * count, so pins and checks are respected.
 *
 * This is a static exchange: it sees what can be taken right away, not threats further ahead. That is
 * what makes a move a sacrifice; whether the sacrifice is sound is the engine's call.
 */
export function materialGivenUp(fen: string, uci: string): number {
  const chess = new Chess(fen);
  // Out of check there is no "before" to compare with, so only the piece moved can be the sacrifice
  // (blocking a check with a piece that gets taken), not whatever else was left hanging.
  const inCheck = chess.inCheck();
  const already = inCheck ? 0 : alreadyThere(fen);
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const won = (move.captured ? VALUE[move.captured]! : 0) + (move.promotion ? VALUE[move.promotion]! - 1 : 0);
  const opponentWins = inCheck ? exchange(chess, move.to) : bestExchange(chess);
  return Math.max(0, opponentWins - already - won);
}

/**
 * What the opponent could win if it were their move in `fen` (the mover not in check): material the
 * mover had left hanging before this move, which the move doesn't sacrifice.
 */
function alreadyThere(fen: string): number {
  const fields = fen.split(" ");
  fields[1] = fields[1] === "w" ? "b" : "w";
  fields[3] = "-"; // no en passant after a pass
  try {
    return bestExchange(new Chess(fields.join(" ")));
  } catch {
    return 0; // not a legal position with the other side to move
  }
}

/** The most the side to move can win by an exchange of captures on any one square. */
function bestExchange(chess: Chess): number {
  const them = chess.turn() === "w" ? "b" : "w";
  let best = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== them || piece.type === "k") continue;
      if (chess.isAttacked(piece.square, chess.turn())) best = Math.max(best, exchange(chess, piece.square));
    }
  }
  return best;
}

/**
 * What the side to move gains by capturing on `sq` and letting the exchange run, each side recapturing
 * with its least valuable piece that can legally do so, and stopping when going on would lose. Never
 * below zero. (En passant aside: it rarely decides a sacrifice.)
 */
export function exchange(chess: Chess, sq: Square): number {
  const attackers = chess
    .attackers(sq, chess.turn())
    .map((from) => ({ from, piece: chess.get(from)!.type }))
    .sort((a, b) => VALUE[a.piece]! - VALUE[b.piece]!);
  for (const { from, piece } of attackers) {
    const promotes = piece === "p" && (sq[1] === "8" || sq[1] === "1");
    let move;
    try {
      move = chess.move({ from, to: sq, promotion: promotes ? "q" : undefined });
    } catch {
      continue; // pinned, or the king would walk into check
    }
    const gain = VALUE[move.captured!]! + (move.promotion ? VALUE[move.promotion]! - 1 : 0);
    const reply = exchange(chess, sq);
    chess.undo();
    return Math.max(0, gain - reply);
  }
  return 0;
}
