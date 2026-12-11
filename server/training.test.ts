import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Scenarios play scripted games with the Player as White. The scripted engine scores positions by material
// unless a test says otherwise. Game 2.Ba6?? leaves the bishop hanging: a Blunder tagged "pieces left undefended".
const HANGING_BISHOP = ["e4", "e5", "Ba6", "bxa6"];

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
  h.withoutBook();
});
afterEach(() => h.cleanup());

const training = async () => (await h.app.inject({ method: "GET", url: "/api/training" })).json();

function scriptHangingBishop() {
  h.engines.scoreAfter(HANGING_BISHOP.slice(0, 3), { cp: 400 });
  h.engines.bestMoveAfter(HANGING_BISHOP.slice(0, 3), "b7a6");
}

describe("Puzzles from analysed games", () => {
  it("turns the Player's Blunder into a Puzzle tagged with its Weakness", async () => {
    scriptHangingBishop();
    await h.playAsWhite(HANGING_BISHOP);

    expect(await training()).toEqual({
      puzzles: 1,
      weaknesses: [{ weakness: "undefendedPieces", puzzles: 1 }],
      gamesToCollect: 0,
    });
  });
});

describe("which errors become Puzzles", () => {
  it("takes Mistakes, but not Inaccuracies or the opponent's errors", async () => {
    // 2.a3 is an Inaccuracy, 3.h3 a Mistake, and the opponent's 3...Nf6 a Miss.
    const inaccuracyAndMistake = ["e4", "e5", "a3", "Nc6", "h3", "Nf6"];
    h.engines.bestMoveAfter(inaccuracyAndMistake.slice(0, 2), "g1f3");
    h.engines.scoreAfter(inaccuracyAndMistake.slice(0, 3), { cp: 100 });
    h.engines.scoreAfter(inaccuracyAndMistake.slice(0, 5), { cp: 250 });
    await h.playAsWhite(inaccuracyAndMistake);
    const labels = await playerLabels();
    expect(labels).toEqual({ a3: "Inaccuracy", h3: "Mistake" });
    expect(await training()).toEqual({ puzzles: 1, weaknesses: [{ weakness: "general", puzzles: 1 }], gamesToCollect: 0 });
  });

  it("takes Misses, tagged by their most specific fact rather than the missed punishment", async () => {
    // 3...Nf6?? allows 4.Qxf7#, which 4.Qe2 misses: facts "missed punishment" then "missed mate".
    const game = ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qe2"];
    h.engines.scoreAfter(game.slice(0, 6), { mate: 1 });
    h.engines.bestMoveAfter(game.slice(0, 6), "h5f7");
    h.engines.bestMoveAfter(game.slice(0, 7), "f8c5");
    await h.playAsWhite(game);
    expect(await playerLabels()).toEqual({ Qe2: "Miss" });
    expect(await training()).toEqual({ puzzles: 1, weaknesses: [{ weakness: "missingMates", puzzles: 1 }], gamesToCollect: 0 });
  });
});

describe("which games feed Training", () => {
  it("leaves out games more than 12 months old", async () => {
    scriptHangingBishop();
    const RECENT = ["e3", "e5", "Ba6", "bxa6"]; // the same hanging bishop, from a different position
    h.engines.scoreAfter(RECENT.slice(0, 3), { cp: 400 });
    h.engines.bestMoveAfter(RECENT.slice(0, 3), "b7a6");
    await h.app.inject({ method: "POST", url: "/api/analysis/apply", payload: { scope: { kind: "all" } } });
    await playGames([
      { id: "old", moves: HANGING_BISHOP, endTime: NOW - 366 * DAY },
      { id: "recent", moves: RECENT, endTime: NOW - 364 * DAY },
    ]);
    expect((await training()).puzzles).toBe(1);
  });

  it("makes one Puzzle of the same error in two games", async () => {
    scriptHangingBishop();
    await playGames([
      { id: "a", moves: HANGING_BISHOP, endTime: NOW - 2 * DAY },
      { id: "b", moves: HANGING_BISHOP, endTime: NOW - DAY },
    ]);
    expect(await training()).toEqual({ puzzles: 1, weaknesses: [{ weakness: "undefendedPieces", puzzles: 1 }], gamesToCollect: 0 });
  });

  it("collects games analysed before Training was opened, once, and keeps them across a restart", async () => {
    scriptHangingBishop();
    await h.playAsWhite(HANGING_BISHOP);
    await training();
    await h.restart();
    await h.analysisIdle();
    expect((await training()).puzzles).toBe(1);
  });
});

describe("collecting in the background", () => {
  it("backfills games analysed before Training existed when the app starts", async () => {
    scriptHangingBishop();
    await h.playAsWhite(HANGING_BISHOP);
    // As the database was before Training: games analysed, no Puzzles collected.
    h.db.exec("DELETE FROM puzzle_sources; DELETE FROM puzzles; DELETE FROM training_games;");
    await h.restart();
    await h.analysisIdle();
    expect(await training()).toMatchObject({ puzzles: 1, gamesToCollect: 0 });
  });

  it("gets past a game whose review can't be built, rather than retrying it for ever", async () => {
    scriptHangingBishop();
    await h.playAsWhite(HANGING_BISHOP);
    // A finished game missing an evaluation ("should not happen") can't be reviewed.
    h.db.exec("DELETE FROM puzzle_sources; DELETE FROM puzzles; DELETE FROM training_games; DELETE FROM position_evals;");
    await h.restart();
    await h.analysisIdle();
    expect(await training()).toMatchObject({ puzzles: 0, gamesToCollect: 0 });
  });
});

const DAY = 24 * 60 * 60;
const NOW = Date.UTC(2026, 11, 9) / 1000; // the test clock

/** Replaces December's games with these, the Player as White, and analyses them. */
async function playGames(games: { id: string; moves: string[]; endTime: number }[]) {
  const dec = h.chessCom.monthUrl("2026-12");
  const [base] = h.chessCom.games(dec);
  h.chessCom.setMonth(
    dec,
    games.map(({ id, moves, endTime }) => ({
      ...base,
      url: `https://www.chess.com/game/live/${id}`,
      end_time: endTime,
      pgn: moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(" ") + " *",
      white: base!.black,
      black: base!.white,
    })),
  );
  await h.app.inject({ method: "POST", url: "/api/sync" });
  await h.analysisIdle();
}

async function playerLabels() {
  const url = "https://www.chess.com/game/live/3001";
  const body = (await h.app.inject({ method: "GET", url: `/api/review?url=${encodeURIComponent(url)}` })).json();
  const errors = (body.review.moves as { san: string; label: string; byPlayer: boolean }[]).filter(
    (m) => m.byPlayer && !["Best", "Excellent", "Good", "Great", "Brilliant", "Book"].includes(m.label),
  );
  return Object.fromEntries(errors.map((m) => [m.san, m.label]));
}
