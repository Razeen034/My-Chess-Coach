import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { materialGivenUp } from "./sacrifice.ts";

/** The position after `san` moves from the start, and the UCI of the next move `next`. */
function at(sans: string[], next: string): [string, string] {
  const c = new Chess();
  for (const m of sans) c.move(m);
  const fen = c.fen();
  const mv = c.move(next);
  return [fen, mv.lan];
}

describe("materialGivenUp: what the opponent can win by exchanges after a move (pawns)", () => {
  it("counts a queen left to a bishop (Légal's Mate, 5.Nxe5)", () => {
    const [fen, uci] = at(["e4", "e5", "Nf3", "d6", "Bc4", "Bg4", "Nc3", "g6"], "Nxe5");
    expect(materialGivenUp(fen, uci)).toBe(5); // wins a pawn, gives up the queen for a bishop
  });

  it("counts a bishop given for a pawn with check (Bxf7+)", () => {
    const [fen, uci] = at(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nd4"], "Bxf7+");
    expect(materialGivenUp(fen, uci)).toBe(2);
  });

  it("counts a knight left where a pawn takes it for free", () => {
    const [fen, uci] = at(["e4", "e5", "Nf3", "h6"], "Ng5");
    expect(materialGivenUp(fen, uci)).toBe(3);
  });

  it("is zero for an even trade", () => {
    const [fen, uci] = at(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"], "Bxc6");
    expect(materialGivenUp(fen, uci)).toBe(0);
  });

  it("is zero for a quiet developing move", () => {
    const [fen, uci] = at(["e4", "e5"], "Nf3");
    expect(materialGivenUp(fen, uci)).toBe(0);
  });

  it("counts a pawn sacrifice as one pawn (which is not enough for Brilliant)", () => {
    const [fen, uci] = at(["e4", "e5"], "f4"); // King's Gambit: ...exf4 wins a pawn
    expect(materialGivenUp(fen, uci)).toBe(1);
  });

  it("doesn't count material that was already there to be taken before the move", () => {
    const [fen, uci] = at(["e4", "d5"], "Nf3"); // e4 was hanging before Nf3 and still is
    expect(materialGivenUp(fen, uci)).toBe(0);
  });

  it("counts only what the move adds to what was already there to be taken", () => {
    // The e4 pawn hangs either way; 2.Ba6 also gives the bishop away.
    const [fen, uci] = at(["e4", "d5"], "Ba6"); // ...Nxa6 or ...bxa6 wins the bishop
    expect(materialGivenUp(fen, uci)).toBe(2); // the bishop (3), less the pawn on e4 already hanging (1)
  });

  it("respects the opponent's legal moves: a pinned piece can't capture", () => {
    // White's c3 knight is pinned to its king by the b4 bishop, so it can't take the knight on e4.
    const [fen, uci] = at(["d4", "e6", "c4", "Bb4+", "Nc3", "Nf6", "e3"], "Ne4");
    expect(materialGivenUp(fen, uci)).toBe(0);
  });

  it("out of check, counts only the piece moved: escaping with the king isn't a sacrifice, blocking with a piece is", () => {
    // Black is in check from the e1 rook; the c3 knight is hanging to the d2 bishop either way.
    const fen = "4k3/8/8/8/8/2n5/3B4/4R1K1 b - - 0 1";
    expect(materialGivenUp(fen, "e8f7")).toBe(0);
    expect(materialGivenUp(fen, "c3e4")).toBe(3); // ...Ne4 blocks, and Rxe4+ takes it
  });
});
