import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { buildBook, openingBook } from "./openings.ts";
import { positionKey } from "./positions.ts";

const keyAfter = (moves: string[]) => {
  const c = new Chess();
  for (const m of moves) c.move(m);
  return positionKey(c.fen());
};

describe("the bundled opening book (Lichess chess-openings, CC0)", () => {
  it("knows the Italian Game: Giuoco Piano", () => {
    const book = openingBook();
    expect(book.nameAt(keyAfter(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"]))).toEqual({ eco: "C50", name: "Italian Game: Giuoco Piano" });
    expect(book.isBook(keyAfter(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "Kf1"]))).toBe(false);
    expect(book.size).toBeGreaterThan(5000);
  });

  it("treats every position along a named line as Book", () => {
    // 2...Nc6 has its own name; positions reached on the way to longer lines are Book too.
    expect(openingBook().isBook(keyAfter(["e4", "e5", "Nf3", "Nc6"]))).toBe(true);
  });
});

describe("buildBook", () => {
  const tsv = (rows: string[]) => ["eco\tname\tpgn", ...rows].join("\n");

  it("names a position after its shortest line, and recognises transpositions", () => {
    const book = buildBook([
      tsv(["A00\tLong Name\t1. Nf3 d5 2. d4", "D02\tQueen's Pawn Game: Zukertort\t1. d4 d5 2. Nf3"]),
    ]);
    // Both lines reach the same position; the shorter name wins either way.
    expect(book.nameAt(keyAfter(["d4", "d5", "Nf3"]))?.name).toBe("Long Name");
    expect(book.isBook(keyAfter(["Nf3", "d5", "d4"]))).toBe(true);
  });

  it("skips malformed lines without failing", () => {
    const book = buildBook([tsv(["A00\tBroken\t1. e4 Ke7 2. Qxz9", "B00\tFine\t1. e4 b6"])]);
    expect(book.nameAt(keyAfter(["e4", "b6"]))?.name).toBe("Fine");
  });
});
