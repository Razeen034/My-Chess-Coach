import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { PuzzleCountCard } from "./Training.tsx";

const html = (el: React.ReactElement) => renderToString(el).replaceAll("<!-- -->", "");

describe("the Training home's Puzzle count", () => {
  it("shows how many Puzzles there are and how many per Weakness, in plain words", () => {
    const out = html(
      <PuzzleCountCard
        counts={{
          puzzles: 1240,
          weaknesses: [
            { weakness: "general", puzzles: 700 },
            { weakness: "undefendedPieces", puzzles: 320 },
            { weakness: "notPunishing", puzzles: 220 },
          ],
          gamesToCollect: 0,
        }}
      />,
    );
    expect(out).toContain("1,240 Puzzles from your last 12 months of games");
    expect(out).toMatch(/<th[^>]*>Leaving pieces undefended<\/th><td[^>]*>320<\/td>/);
    expect(out).toMatch(/<th[^>]*>Not punishing errors<\/th><td[^>]*>220<\/td>/);
    expect(out).toMatch(/<th[^>]*>General<\/th><td[^>]*>700<\/td>/);
  });

  it("lists General last, as it's never a Weakness to focus on", () => {
    const out = html(
      <PuzzleCountCard
        counts={{ puzzles: 3, weaknesses: [{ weakness: "general", puzzles: 2 }, { weakness: "missingForks", puzzles: 1 }], gamesToCollect: 0 }}
      />,
    );
    expect(out.indexOf("Missing forks")).toBeLessThan(out.indexOf("General"));
  });

  it("says where Puzzles come from when there are none yet", () => {
    const out = html(<PuzzleCountCard counts={{ puzzles: 0, weaknesses: [], gamesToCollect: 0 }} />);
    expect(out).toContain("No Puzzles yet");
    expect(out).toContain("analysed");
    expect(out).not.toContain("<table");
  });

  it("says when games are still being gone through, so the count will grow", () => {
    const out = html(<PuzzleCountCard counts={{ puzzles: 40, weaknesses: [{ weakness: "general", puzzles: 40 }], gamesToCollect: 683 }} />);
    expect(out).toContain("Still going through 683 analysed games");
  });

  it("says it's going through games rather than \"No Puzzles yet\" while the first ones are collected", () => {
    const out = html(<PuzzleCountCard counts={{ puzzles: 0, weaknesses: [], gamesToCollect: 12 }} />);
    expect(out).toContain("Still going through 12 analysed games");
    expect(out).not.toContain("No Puzzles yet");
  });

  it("says one Puzzle, not one Puzzles", () => {
    const out = html(<PuzzleCountCard counts={{ puzzles: 1, weaknesses: [{ weakness: "missingMates", puzzles: 1 }], gamesToCollect: 0 }} />);
    expect(out).toContain("1 Puzzle from your last 12 months of games");
  });
});
