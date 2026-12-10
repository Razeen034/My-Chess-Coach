import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
});
afterEach(() => h.cleanup());

const sync = () => h.app.inject({ method: "POST", url: "/api/sync" });
const games = async () =>
  (await h.app.inject({ method: "GET", url: "/api/games?limit=100" })).json().games as Record<string, unknown>[];
const ids = (list: Record<string, unknown>[]) => list.map((g) => String(g.url).split("/").pop());

describe("sync", () => {
  it("imports only standard-chess rapid games, at any time control, newest first", async () => {
    await h.saveSettings();
    const res = await sync();

    expect(res.statusCode).toBe(200);
    // Skipped: 1002 blitz, 1003 chess960, 2003 bullet. Failed: 2002 (no PGN).
    expect(ids(await games())).toEqual(["3001", "2004", "2001", "1004", "1001"]);
    expect(res.json()).toMatchObject({ imported: 5, monthsChecked: 3, monthsUnchanged: 0, monthsSkipped: 0 });
  });

  it("stores each Imported Game from the Player's side", async () => {
    await h.saveSettings();
    await sync();
    const byId = Object.fromEntries((await games()).map((g) => [String(g.url).split("/").pop(), g]));

    expect(byId["1001"]).toEqual({
      url: "https://www.chess.com/game/live/1001",
      endTime: 1790000000,
      colour: "white",
      opponent: "rook_raider",
      playerRating: 612,
      opponentRating: 640,
      result: "win",
      timeControl: "600",
      rated: true,
      accuracies: { white: 78.4, black: 61.2 },
      chessComAccuracy: 78.4, // the Player's, as Chess.com shows it
      opening: "Italian Game: Giuoco Piano", // from the moves; needs no analysis
      analysis: null, // older than the default 60-day analysis scope
      summary: null, // so no summary yet
    });
    // Username matching ignores case ("TEST_PAWN" in the record).
    expect(byId["1004"]).toMatchObject({ colour: "black", opponent: "knight_owl", result: "draw", timeControl: "600+5", accuracies: null });
    expect(byId["2001"]).toMatchObject({ colour: "black", result: "loss", rated: false, timeControl: "900+10" });
    expect(byId["2004"]).toMatchObject({ result: "draw" }); // timevsinsufficient
    expect(byId["3001"]).toMatchObject({ colour: "black", result: "win" });
  });

  it("identifies itself to Chess.com with the Player's contact email", async () => {
    await h.saveSettings({ contactEmail: "me@example.org" });
    await sync();
    expect(h.chessCom.log.contactEmails).toEqual(["me@example.org"]);
  });

  it("creates no duplicates on re-sync, and only asks Chess.com about the newest two months", async () => {
    await h.saveSettings();
    await sync();
    h.chessCom.log.fetched.length = 0;

    const again = await sync();
    // Dec and Nov are asked (and unchanged); Oct was checked moments ago, so it isn't asked at all.
    expect(again.json()).toMatchObject({ imported: 0, monthsChecked: 2, monthsUnchanged: 2, monthsSkipped: 1 });
    expect(h.chessCom.log.notModified).toEqual([h.chessCom.monthUrl("2026-12"), h.chessCom.monthUrl("2026-11")]);
    expect(h.chessCom.log.fetched).toEqual([]);
    expect(await games()).toHaveLength(5);
  });

  it("rechecks older months once they haven't been checked for a week", async () => {
    await h.saveSettings();
    await sync();
    const oct = h.chessCom.monthUrl("2026-10");
    const [first] = h.chessCom.games(oct);
    h.chessCom.setMonth(oct, [{ ...first, accuracies: { white: 90, black: 40 } }]);

    h.advanceTime(6 * 24 * 3600_000);
    expect((await sync()).json()).toMatchObject({ monthsSkipped: 1 });
    expect((await games()).find((g) => String(g.url).endsWith("1001"))).toMatchObject({ accuracies: { white: 78.4, black: 61.2 } });

    h.advanceTime(2 * 24 * 3600_000);
    expect((await sync()).json()).toMatchObject({ monthsChecked: 3, monthsSkipped: 0 });
    expect((await games()).find((g) => String(g.url).endsWith("1001"))).toMatchObject({ accuracies: { white: 90, black: 40 } });
  });

  it("retries an older month that failed, without waiting a week", async () => {
    await h.saveSettings();
    const oct = h.chessCom.monthUrl("2026-10");
    h.chessCom.failMonth(oct);
    await sync();
    expect(ids(await games())).not.toContain("1001");

    h.chessCom.healMonth(oct);
    const res = await sync();
    expect(res.json()).toMatchObject({ imported: 2, monthsSkipped: 0 });
    expect(ids(await games())).toContain("1001");
  });

  it("picks up new games when a month changes", async () => {
    await h.saveSettings();
    await sync();

    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    const newer = { ...base, url: "https://www.chess.com/game/live/3002", end_time: 1795100000 };
    h.chessCom.setMonth(dec, [base, newer]);

    const res = await sync();
    expect(res.json()).toMatchObject({ imported: 1, monthsUnchanged: 1, monthsSkipped: 1 });
    expect(ids(await games())[0]).toBe("3002");
  });

  it("fills in Chess.com accuracy when a game is later reviewed there", async () => {
    await h.saveSettings();
    await sync();

    const dec = h.chessCom.monthUrl("2026-12");
    const [game] = h.chessCom.games(dec);
    h.chessCom.setMonth(dec, [{ ...game, accuracies: { white: 55.5, black: 81.25 } }]);
    await sync();

    expect((await games())[0]).toMatchObject({ accuracies: { white: 55.5, black: 81.25 } });
  });

  it("reports a malformed game and keeps the rest of its month", async () => {
    await h.saveSettings();
    const res = await sync();
    expect(res.json().failures).toEqual([
      { month: "2026-11", game: "https://www.chess.com/game/live/2002", reason: "game has no PGN" },
    ]);
    expect(ids(await games())).toContain("2004");
  });

  it("carries on past a month that fails, and retries it next time", async () => {
    await h.saveSettings();
    const nov = h.chessCom.monthUrl("2026-11");
    h.chessCom.failMonth(nov);

    const first = await sync();
    expect(first.statusCode).toBe(200);
    expect(first.json().failures).toContainEqual({ month: "2026-11", reason: "HTTP 500" });
    expect(ids(await games())).toEqual(["3001", "1004", "1001"]);

    h.chessCom.healMonth(nov);
    const second = await sync();
    expect(second.json()).toMatchObject({ imported: 2, monthsUnchanged: 1, monthsSkipped: 1 });
    expect(await games()).toHaveLength(5);
  });

  it("gives a clear error for an unknown username", async () => {
    await h.saveSettings({ chessComUsername: "nobody_here" });
    const res = await sync();
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('Chess.com has no player named "nobody_here".');
  });

  it("asks for a username before syncing", async () => {
    await h.saveSettings({ chessComUsername: "" });
    const res = await sync();
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/username/);
  });

  it("runs one sync at a time: overlapping requests share the same result", async () => {
    await h.saveSettings();
    h.chessCom.setLatency(30);
    const [a, b] = await Promise.all([sync(), sync()]);
    expect(a.json()).toMatchObject({ imported: 5 });
    expect(a.json()).toEqual(b.json());
    expect(h.chessCom.log.fetched).toHaveLength(3);
  });

  it("keeps Imported Games across a restart", async () => {
    await h.saveSettings();
    await sync();
    const res = await (await h.restart()).inject({ method: "GET", url: "/api/games" });
    expect(res.json().total).toBe(5);
  });
});

describe("game list", () => {
  it("is empty before any sync or without a username", async () => {
    expect(await games()).toEqual([]);
    await h.saveSettings();
    expect(await games()).toEqual([]);
  });

  it("only shows the current Player's games", async () => {
    await h.saveSettings();
    await sync();
    await h.saveSettings({ chessComUsername: "someone_else" });
    expect(await games()).toEqual([]);
  });
});
