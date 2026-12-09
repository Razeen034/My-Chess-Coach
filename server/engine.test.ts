import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { parseInfo, stockfishEngine, EnginePool } from "./engine.ts";
import { countPlies, gamePositions, winChance } from "./positions.ts";

describe("parseInfo", () => {
  it("reads a multipv line with a centipawn score", () => {
    expect(
      parseInfo("info depth 16 seldepth 22 multipv 2 score cp -35 nodes 1000 nps 1 hashfull 0 tbhits 0 time 5 pv e7e5 g1f3 b8c6"),
    ).toEqual({ depth: 16, multipv: 2, move: "e7e5", score: { cp: -35 }, pv: ["e7e5", "g1f3", "b8c6"] });
  });

  it("reads a mate score", () => {
    expect(parseInfo("info depth 9 score mate -3 pv h7h6 d8h4")?.score).toEqual({ mate: -3 });
  });

  it("ignores lines without a PV and bound (unfinished) scores", () => {
    expect(parseInfo("info string NNUE evaluation using nn-1.nnue")).toBeNull();
    expect(parseInfo("info depth 10 score cp 20 lowerbound pv e2e4")).toBeNull();
  });
});

describe("gamePositions", () => {
  it("lists every position with the move played from it", () => {
    const ps = gamePositions('[Event "x"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 2. Nf3 1-0');
    expect(ps.map((p) => p.played)).toEqual(["e2e4", "e7e5", "g1f3", null]);
    expect(ps[0]!.key).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -");
  });

  it("marks checkmate so the engine is not asked", () => {
    const ps = gamePositions("1. f3 e5 2. g4 Qh4# 0-1");
    expect(ps.at(-1)!.terminal).toBe("checkmate");
  });
});

describe("countPlies", () => {
  it("counts half-moves, ignoring headers, clocks and the result", () => {
    expect(countPlies('[Event "x"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:09:58.5]} 1... e5 2. Nf3 Nc6 3. Bb5 1-0')).toBe(5);
  });
});

describe("winChance", () => {
  it("is 0.5 at equality, rises with advantage, and is decided by mate", () => {
    expect(winChance({ cp: 0 })).toBeCloseTo(0.5);
    expect(winChance({ cp: 300 })).toBeGreaterThan(0.7);
    expect(winChance({ mate: 2 })).toBe(1);
    expect(winChance({ mate: -1 })).toBe(0);
  });
});

// The real engine, when Stockfish is installed (skipped otherwise).
const STOCKFISH = ["/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish"].find(existsSync);

describe.skipIf(!STOCKFISH)("Stockfish over UCI", () => {
  it("finds mate in one with two lines, repeatably", async () => {
    const engine = stockfishEngine(STOCKFISH!);
    const fen = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"; // Rd8#
    const a = await engine.analyse({ fen, depth: 10, multiPv: 2 });
    const b = await engine.analyse({ fen, depth: 10, multiPv: 2 });
    engine.close();
    expect(a.lines[0]).toMatchObject({ move: "d1d8", score: { mate: 1 } });
    expect(a.lines).toHaveLength(2);
    expect(b).toEqual(a);
  });

  it("runs searches across a pool", async () => {
    const pool = new EnginePool(() => stockfishEngine(STOCKFISH!), 2);
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const results = await Promise.all([1, 2, 3].map(() => pool.analyse({ fen: start, depth: 8, multiPv: 1 })));
    pool.close();
    expect(results.every((r) => r.depth >= 8 && r.lines.length === 1)).toBe(true);
  });

  it("reports a missing binary", async () => {
    const engine = stockfishEngine("/nowhere/stockfish");
    await expect(engine.analyse({ fen: "8/8/8/8/8/8/8/K6k w - - 0 1", depth: 1, multiPv: 1 })).rejects.toThrow(/Stockfish/);
    engine.close();
  });
});
