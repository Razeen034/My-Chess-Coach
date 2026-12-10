import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { GameRow, GameRowPlaceholders, formatTimeControl, type ListedGame } from "./Games.tsx";

describe("formatTimeControl", () => {
  it.each([
    ["600", "10 min"],
    ["600+5", "10 | 5"],
    ["900+10", "15 | 10"],
    ["1200", "20 min"],
    ["weird", "weird"],
  ])("%s → %s", (tc, shown) => expect(formatTimeControl(tc)).toBe(shown));
});

const game: ListedGame = {
  url: "https://www.chess.com/game/live/1",
  endTime: 1795000000,
  colour: "black",
  opponent: "rook_raider",
  playerRating: 637,
  opponentRating: 660,
  result: "loss",
  timeControl: "600",
  rated: true,
  accuracies: { white: 70.1, black: 58.2 },
  analysis: "done",
  summary: { blunders: 2, mistakes: 0, misses: 3, accuracy: 61.4, chessComAccuracy: 58.2, opening: "Italian Game: Giuoco Piano" },
};
const row = (g: ListedGame) =>
  renderToString(
    <table>
      <tbody>
        <GameRow game={g} onReview={() => {}} />
      </tbody>
    </table>,
  ).replaceAll("<!-- -->", "");

describe("GameRow", () => {
  it("shows the result as a lettered square", () => {
    expect(row(game)).toMatch(/<span class="result-square loss" title="Loss">L<\/span>/);
    expect(row({ ...game, result: "win" })).toMatch(/<span class="result-square win" title="Win">W<\/span>/);
    expect(row({ ...game, result: "draw" })).toMatch(/<span class="result-square draw" title="Draw">D<\/span>/);
  });

  it("lists both players with their ratings, White first, the Player as You", () => {
    const out = row(game); // the Player had Black
    expect(out.indexOf("rook_raider")).toBeLessThan(out.indexOf("You"));
    expect(out).toMatch(/rook_raider<\/button> <span class="rating">\(660\)<\/span>/);
    expect(out).toMatch(/You <span class="rating">\(637\)<\/span>/);
  });

  it("shows the opening, the Player's accuracy beside Chess.com's, and the date with the time control", () => {
    const out = row(game);
    expect(out).toMatch(/<td class="col-opening">Italian Game: Giuoco Piano<\/td>/);
    expect(out).toMatch(/<strong>61\.4<\/strong><span class="chesscom" title="Chess.com&#x27;s own accuracy">Chess\.com 58\.2<\/span>/);
    expect(out).toContain("10 min");
  });

  it("shows the Player's Blunders, Mistakes and Misses as symbol pills, leaving out the ones at zero", () => {
    const out = row(game);
    expect(out).toMatch(/<span class="pill blunder" title="2 Blunders">\?\? 2<\/span>/);
    expect(out).toMatch(/<span class="pill miss" title="3 Misses">✗ 3<\/span>/);
    expect(out).not.toContain("pill mistake");
    const clean = row({ ...game, summary: { ...game.summary!, blunders: 0, misses: 0 } });
    expect(clean).toContain("No errors");
  });

  it("says where analysis stands for a game that isn't analysed", () => {
    expect(row({ ...game, analysis: null, summary: null })).toContain("Not analysed");
    expect(row({ ...game, analysis: "queued", summary: null })).toContain("Queued");
    expect(row({ ...game, analysis: "analysing", summary: null })).toContain("Analysing…");
    expect(row({ ...game, analysis: "failed", summary: null })).toContain("Couldn&#x27;t read");
  });
});

describe("loading", () => {
  it("shows grey placeholder rows while the first page loads", () => {
    const out = renderToString(
      <table>
        <tbody>
          <GameRowPlaceholders rows={3} />
        </tbody>
      </table>,
    );
    expect(out.match(/class="placeholder-row"/g)).toHaveLength(3);
    expect(out).toContain('aria-hidden="true"');
  });
});
