import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { SummaryCells, formatTimeControl } from "./Games.tsx";

describe("formatTimeControl", () => {
  it.each([
    ["600", "10 min"],
    ["600+5", "10 | 5"],
    ["900+10", "15 | 10"],
    ["1200", "20 min"],
    ["weird", "weird"],
  ])("%s → %s", (tc, shown) => expect(formatTimeControl(tc)).toBe(shown));
});

describe("SummaryCells", () => {
  const html = (summary: Parameters<typeof SummaryCells>[0]["summary"]) =>
    renderToString(<table><tbody><tr><SummaryCells summary={summary} /></tr></tbody></table>).replaceAll("<!-- -->", "");

  it("shows accuracy (with Chess.com's) and the Player's Blunders, Mistakes and Misses", () => {
    const out = html({ blunders: 2, mistakes: 0, misses: 3, accuracy: 61.4, chessComAccuracy: 58.2 });
    expect(out).toContain("61.4");
    expect(out).toContain("(58.2)");
    expect(out).toMatch(/title="2 blunders">2</);
    expect(out).toMatch(/class="num count zero" title="0 mistakes">0</);
    expect(out).toMatch(/title="3 misses">3</);
  });

  it("is blank for a game that isn't analysed", () => {
    expect(html(null).match(/–/g)).toHaveLength(4);
  });
});
