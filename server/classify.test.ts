import { describe, it, expect } from "vitest";
import { expectedPoints, flip, labelFor } from "./classify.ts";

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
