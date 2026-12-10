import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Fixture games play 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5. Game 2004 (Player White) is in the default analysis scope
// and has no Chess.com accuracy; game 1001 (Player White) is outside it and has Chess.com's 78.4 / 61.2.
const LINE = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"];
const url = (id: string) => `https://www.chess.com/game/live/${id}`;

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
  h.withoutBook(); // the fixture line is all theory; script quality labels instead
});
afterEach(() => h.cleanup());

const review = async (id: string) =>
  (await h.app.inject({ method: "GET", url: `/api/review?url=${encodeURIComponent(url(id))}` })).json().review;
const games = async () => (await h.app.inject({ method: "GET", url: "/api/games?limit=100" })).json().games;
const syncAndSettle = async () => {
  await h.app.inject({ method: "POST", url: "/api/sync" });
  await h.analysisIdle();
};

describe("Game summary", () => {
  it("gives both sides 100% accuracy when nobody loses anything, and no Chess.com accuracy when the game has none", async () => {
    await syncAndSettle();
    const { summary } = await review("2004");
    expect(summary.accuracy).toEqual({ white: 100, black: 100 });
    expect(summary.chessComAccuracy).toBeNull();
  });

  it("marks down the side that threw away the game, not the side that kept the gift", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 }); // 3.Bc4: Black 4 pawns up...
    h.engines.scoreAfter(LINE.slice(0, 6), { cp: -400 }); // ...and 3...Bc5 keeps it
    await syncAndSettle();
    const { summary } = await review("2004");
    expect(summary.accuracy.black).toBe(100);
    expect(summary.accuracy.white).toBeLessThan(80);
  });

  it("counts each of the ten labels for the Player and the opponent", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 });
    h.engines.bestMoveAfter(LINE.slice(0, 4), "f1b5");
    await syncAndSettle();
    const { counts } = (await review("2004")).summary;
    expect(Object.keys(counts.player)).toHaveLength(10);
    expect(counts.player).toMatchObject({ Blunder: 1, Brilliant: 0, Book: 0 });
    expect(counts.opponent).toMatchObject({ Miss: 1 }); // 3...Bc5 gave it straight back
    const total = (c: Record<string, number>) => Object.values(c).reduce((s, n) => s + n, 0);
    expect(total(counts.player)).toBe(3);
    expect(total(counts.opponent)).toBe(3);
  });

  it("shows Chess.com's own accuracy next to ours when the game has it", async () => {
    await syncAndSettle();
    await h.app.inject({ method: "POST", url: "/api/analysis/game", payload: { url: url("1001") } });
    await h.analysisIdle();
    const { summary } = await review("1001");
    expect(summary.chessComAccuracy).toEqual({ white: 78.4, black: 61.2 });
    expect(summary.accuracy).toEqual({ white: 100, black: 100 });
  });
});

describe("Game list", () => {
  it("shows the Player's Blunders, Mistakes and Misses and accuracy for analysed games only", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 }); // the Player's 3.Bc4 is a Blunder
    await syncAndSettle();
    const list = await games();
    const analysed = list.find((g: { url: string }) => g.url === url("2004"));
    expect(analysed.summary).toMatchObject({ blunders: 1, mistakes: 0, misses: 0, chessComAccuracy: null });
    expect(analysed.summary.accuracy).toBeLessThan(80);

    const notAnalysed = list.find((g: { url: string }) => g.url === url("1001"));
    expect(notAnalysed.summary).toBeNull();
  });

  it("names each game's opening from its moves, analysed or not, or none when it never was in the book", async () => {
    await syncAndSettle();
    const opening = async (id: string) => (await games()).find((g: { url: string }) => g.url === url(id)).opening;
    expect(await opening("2004")).toBeNull(); // the book is emptied for these tests
    h.withBook();
    expect(await opening("2004")).toMatch(/^Italian Game/); // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5, analysed
    expect(await opening("1001")).toMatch(/^Italian Game/); // the same moves, outside the analysis scope
  });

  it("gives every game the Player's Chess.com accuracy when Chess.com has one, analysed or not", async () => {
    await syncAndSettle();
    const g = (await games()).find((x: { url: string }) => x.url === url("1001")); // not analysed
    expect(g.summary).toBeNull();
    expect(g.chessComAccuracy).toBe(78.4); // the Player was White
    expect((await games()).find((x: { url: string }) => x.url === url("2004")).chessComAccuracy).toBeNull();
  });

  it("includes the Player's Chess.com accuracy, from the Player's side", async () => {
    await syncAndSettle();
    await h.app.inject({ method: "POST", url: "/api/analysis/game", payload: { url: url("1001") } });
    await h.analysisIdle();
    const g = (await games()).find((x: { url: string }) => x.url === url("1001"));
    expect(g.summary).toMatchObject({ accuracy: 100, chessComAccuracy: 78.4 }); // the Player was White
  });

  it("shows Chess.com's accuracy to one decimal, cut as Chess.com shows it", async () => {
    await syncAndSettle();
    h.db.prepare("UPDATE imported_games SET accuracy_white = 44.47, accuracy_black = 43.99 WHERE url = ?").run(url("2004"));
    expect((await review("2004")).summary.chessComAccuracy).toEqual({ white: 44.4, black: 43.9 });
  });
});
