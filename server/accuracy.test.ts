import { describe, it, expect } from "vitest";
import { gameAccuracy, moveAccuracy } from "./accuracy.ts";

describe("moveAccuracy: Lichess's curve over win % lost", () => {
  it("is 100 for a move that loses nothing (or gains)", () => {
    expect(moveAccuracy(50, 50)).toBe(100);
    expect(moveAccuracy(40, 60)).toBe(100);
  });

  it("falls off with the win % lost", () => {
    expect(moveAccuracy(60, 50)).toBeCloseTo(64.6, 1); // 10 points lost
    expect(moveAccuracy(90, 10)).toBeCloseTo(1.0, 1); // a game thrown away
    expect(moveAccuracy(100, 0)).toBe(0);
  });
});

describe("gameAccuracy", () => {
  it("is 100 for both sides when nobody loses anything", () => {
    expect(gameAccuracy([50, 50, 50, 50, 50, 50, 50])).toEqual({ white: 100, black: 100 });
  });

  it("marks down only the side that lost win %", () => {
    // White's 3rd move throws away 40 points; Black keeps the gift.
    const acc = gameAccuracy([50, 50, 50, 50, 50, 10, 10, 10, 10]);
    expect(acc.black).toBe(100);
    expect(acc.white).toBeLessThan(70);
    expect(acc.white).toBeGreaterThan(20);
  });

  it("weighs a harmonic mean in, so one disaster costs more than an average would", () => {
    const one = gameAccuracy([50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10]).white;
    const plainMean = (100 * 5 + moveAccuracy(50, 10)) / 6;
    expect(one).toBeLessThan(plainMean);
  });

  it("starts from Black's move when Black moves first", () => {
    // White's win %: start, after Black's move, after White's move.
    const whiteErred = gameAccuracy([50, 50, 10], "black");
    expect(whiteErred.black).toBe(100);
    expect(whiteErred.white).toBeLessThan(100);
    expect(gameAccuracy([50, 90, 90], "black").black).toBeLessThan(100); // Black's move gave White 40 points
  });

  it("is null for a side with no moves", () => {
    expect(gameAccuracy([50, 50])).toEqual({ white: 100, black: null });
  });
});
