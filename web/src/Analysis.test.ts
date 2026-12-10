import { describe, it, expect } from "vitest";
import { describeScope, formatDuration, reanalyseOffer } from "./Analysis.tsx";

describe("formatDuration", () => {
  it.each([
    [3, "a few seconds"],
    [45, "under a minute"],
    [150, "about 2 min 30 s"],
    [540, "about 9 min"],
    [4800, "about 1 h 20 min"],
    [3600 * 6, "about 6 h"],
  ])("%i s → %s", (s, text) => expect(formatDuration(s)).toBe(text));
});

describe("describeScope", () => {
  it("names each kind of scope", () => {
    expect(describeScope({ kind: "days", days: 60 })).toBe("the last 60 days");
    expect(describeScope({ kind: "days", days: 365 })).toBe("the last year");
    expect(describeScope({ kind: "games", count: 100 })).toBe("the last 100 games");
    expect(describeScope({ kind: "all" })).toBe("all games");
  });
});

describe("reanalyseOffer", () => {
  const est = (games: number, toAnalyse: number, seconds = toAnalyse * 10) => ({ games, toAnalyse, positions: toAnalyse * 50, seconds });

  it("offers a re-analysis only when some analysed games were done at shallower depths than now", () => {
    // 164 games, all analysed at the current depths: nothing to redo.
    expect(reanalyseOffer(est(164, 0), est(164, 0))).toEqual({ kind: "up-to-date" });
    // 2 still to analyse, the other 3 up to date: re-analysing adds nothing beyond plain analysis.
    expect(reanalyseOffer(est(5, 2), est(5, 2))).toEqual({ kind: "up-to-date" });
    // The depths went up: all 5 need it again.
    expect(reanalyseOffer(est(5, 2), est(5, 5, 300))).toEqual({ kind: "offer", games: 5, seconds: 300 });
  });

  it("offers nothing for a selection with no analysed games, or before the estimates arrive", () => {
    expect(reanalyseOffer(est(5, 5), est(5, 5))).toBeNull();
    expect(reanalyseOffer(null, null)).toBeNull();
  });
});

