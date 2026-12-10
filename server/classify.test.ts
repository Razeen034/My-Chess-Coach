import { describe, it, expect } from "vitest";
import { expectedPoints, finalLabel, flip, labelFor, type Label, type MoveFacts } from "./classify.ts";

describe("labelFor: Chess.com's Expected Points lost cutoffs", () => {
  it.each([
    [0, "Best"],
    [0.0001, "Excellent"],
    [0.0199, "Excellent"],
    [0.02, "Good"],
    [0.0499, "Good"],
    [0.05, "Inaccuracy"],
    [0.0999, "Inaccuracy"],
    [0.1, "Mistake"],
    [0.1999, "Mistake"],
    [0.2, "Blunder"],
    [0.95, "Blunder"],
    [0.1 - 1e-12, "Mistake"], // floating-point noise doesn't move a boundary
    [0.3 - 0.2, "Mistake"], // 0.09999999999999998
  ])("losing %f is %s", (loss, label) => expect(labelFor(loss, false)).toBe(label));

  it("playing the engine's Best Move is always Best", () => {
    expect(labelFor(0.07, true)).toBe("Best");
  });
});

describe("expectedPoints", () => {
  it("is 0.5 at equality for any rating", () => {
    expect(expectedPoints({ cp: 0 }, 600)).toBeCloseTo(0.5);
    expect(expectedPoints({ cp: 0 }, 2000)).toBeCloseTo(0.5);
  });

  it("values the same advantage more for a stronger player", () => {
    const at600 = expectedPoints({ cp: 300 }, 600);
    const at2000 = expectedPoints({ cp: 300 }, 2000);
    expect(at600).toBeGreaterThan(0.5);
    expect(at2000).toBeGreaterThan(at600);
  });

  it("is symmetric: the two sides' Expected Points sum to 1", () => {
    expect(expectedPoints({ cp: 150 }, 800) + expectedPoints(flip({ cp: 150 }), 800)).toBeCloseTo(1);
  });

  it("treats mate as decided", () => {
    expect(expectedPoints({ mate: 3 }, 600)).toBe(1);
    expect(expectedPoints({ mate: -2 }, 600)).toBe(0);
    expect(flip({ mate: 3 })).toEqual({ mate: -3 });
  });
});

describe("finalLabel: Miss, Great and Brilliant", () => {
  // A level position where the mover plays the engine's Best Move and nothing special happens.
  const quiet: MoveFacts = {
    rating: 1500,
    base: "Best",
    expectedPointsBefore: 0.5,
    expectedPointsAfter: 0.5,
    expectedPointsLost: 0,
    engineWinBefore: 0.5,
    runnerUpLost: null,
    opponentMove: { label: "Best", moverExpectedPointsBefore: 0.5 },
    materialGivenUp: () => 0,
    recapture: false,
  };

  it("leaves an ordinary move's label alone", () => {
    expect(finalLabel(quiet)).toBe("Best");
    expect(finalLabel({ ...quiet, base: "Mistake", expectedPointsAfter: 0.38, expectedPointsLost: 0.12 })).toBe("Mistake");
  });

  it("Miss: any error right after the opponent's Mistake or Blunder, however much it gives back", () => {
    const after = (label: Label) => ({ ...quiet, expectedPointsBefore: 0.7, opponentMove: { label, moverExpectedPointsBefore: 0.5 } });
    expect(finalLabel({ ...after("Mistake"), base: "Inaccuracy", expectedPointsAfter: 0.64, expectedPointsLost: 0.06 })).toBe("Miss");
    expect(finalLabel({ ...after("Blunder"), base: "Blunder", expectedPointsAfter: 0.2, expectedPointsLost: 0.5 })).toBe("Miss"); // even ending worse than before
    expect(finalLabel({ ...after("Blunder"), base: "Good", expectedPointsAfter: 0.67, expectedPointsLost: 0.03 })).toBe("Good"); // not an error
  });

  it("Miss: not after the opponent's Inaccuracy, nor after their own Miss", () => {
    const after = (label: Label) => ({ ...quiet, base: "Mistake" as const, expectedPointsBefore: 0.7, expectedPointsAfter: 0.55, expectedPointsLost: 0.15, opponentMove: { label, moverExpectedPointsBefore: 0.5 } });
    expect(finalLabel(after("Inaccuracy"))).toBe("Mistake");
    expect(finalLabel(after("Miss"))).toBe("Mistake");
    expect(finalLabel(after("Excellent"))).toBe("Mistake");
  });

  it("Great: the only move that doesn't lose significant Expected Points", () => {
    expect(finalLabel({ ...quiet, runnerUpLost: 0.15 })).toBe("Great");
    expect(finalLabel({ ...quiet, runnerUpLost: 0.04 })).toBe("Best");
    expect(finalLabel({ ...quiet, base: "Excellent", expectedPointsLost: 0.01, runnerUpLost: 0.15 })).toBe("Excellent");
  });

  it("Great: never for taking back a piece that was just captured (only move, but obvious)", () => {
    expect(finalLabel({ ...quiet, runnerUpLost: 0.25, recapture: true })).toBe("Best");
    const turn = { ...quiet, recapture: true, opponentMove: { label: "Blunder" as const, moverExpectedPointsBefore: 0.2 } };
    expect(finalLabel({ ...turn, expectedPointsBefore: 0.55, expectedPointsAfter: 0.55 })).toBe("Best");
  });

  it("Great: a Best Move that turns a losing position into equal or better", () => {
    const turn = { ...quiet, opponentMove: { label: "Blunder" as const, moverExpectedPointsBefore: 0.2 } };
    expect(finalLabel({ ...turn, expectedPointsBefore: 0.55, expectedPointsAfter: 0.55 })).toBe("Great");
    expect(finalLabel({ ...turn, expectedPointsBefore: 0.35, expectedPointsAfter: 0.35 })).toBe("Best"); // still losing
    expect(finalLabel({ ...turn, expectedPointsBefore: 0.42, expectedPointsAfter: 0.42 })).toBe("Best"); // better, but still not equal
  });

  it("Brilliant: a (near-)Best sacrifice that keeps the mover level or better, not from a completely winning position", () => {
    const sac = { ...quiet, materialGivenUp: () => 3 };
    expect(finalLabel(sac)).toBe("Brilliant");
    expect(finalLabel({ ...sac, materialGivenUp: () => 1 })).toBe("Best"); // a pawn is not enough
    expect(finalLabel({ ...sac, expectedPointsAfter: 0.3, expectedPointsBefore: 0.3 })).toBe("Best"); // left worse
    expect(finalLabel({ ...sac, expectedPointsBefore: 0.85, expectedPointsAfter: 0.85, engineWinBefore: 0.93 })).toBe("Best"); // already completely winning
    expect(finalLabel({ ...sac, expectedPointsBefore: 0.85, expectedPointsAfter: 0.85, engineWinBefore: 0.8 })).toBe("Brilliant"); // winning, not completely
    expect(finalLabel({ ...sac, base: "Inaccuracy", expectedPointsAfter: 0.44, expectedPointsLost: 0.06 })).toBe("Inaccuracy");
    expect(finalLabel({ ...sac, runnerUpLost: 0.3 })).toBe("Brilliant"); // Brilliant outranks Great
  });

  it("is more lenient with Great and Brilliant at lower ratings, as Chess.com describes", () => {
    const greatish = { ...quiet, runnerUpLost: 0.08 };
    expect(finalLabel({ ...greatish, rating: 600 })).toBe("Great");
    expect(finalLabel({ ...greatish, rating: 2200 })).toBe("Best");

    const nearBestSac = { ...quiet, base: "Good" as const, expectedPointsAfter: 0.47, expectedPointsLost: 0.03, materialGivenUp: () => 3 };
    expect(finalLabel({ ...nearBestSac, rating: 600 })).toBe("Brilliant");
    expect(finalLabel({ ...nearBestSac, rating: 2200 })).toBe("Good");
  });
});
