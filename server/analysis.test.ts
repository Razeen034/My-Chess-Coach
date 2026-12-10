import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Every fixture game plays 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5: 7 positions, none terminal.
// With the test clock at 2026-12-09, the default 60-day scope holds games 2001, 2004 and 3001.
const LINE = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"];
const IN_DEFAULT_SCOPE = ["3001", "2004", "2001"];

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
});
afterEach(() => h.cleanup());

const post = (url: string, payload?: object) => h.app.inject({ method: "POST", url, payload: payload ?? {} });
const status = async () => (await h.app.inject({ method: "GET", url: "/api/analysis" })).json();
const gameStatuses = async () =>
  Object.fromEntries(
    ((await h.app.inject({ method: "GET", url: "/api/games?limit=100" })).json().games as { url: string; analysis: string }[]).map(
      (g) => [g.url.split("/").pop(), g.analysis],
    ),
  );
const url = (id: string) => `https://www.chess.com/game/live/${id}`;
const syncAndSettle = async () => {
  await post("/api/sync");
  await h.analysisIdle();
};

describe("default scope", () => {
  it("analyses the last 60 days automatically after a sync", async () => {
    await syncAndSettle();
    expect(await gameStatuses()).toEqual({ "3001": "done", "2004": "done", "2001": "done", "1004": null, "1001": null });
    expect(await status()).toMatchObject({
      scope: { kind: "days", days: 60 },
      inScope: 3,
      analysedInScope: 3,
      paused: false,
      error: null,
    });
  });
});

describe("efficiency", () => {
  it("evaluates each distinct position once, reusing it across games", async () => {
    await syncAndSettle();
    // 3 identical games, 7 distinct positions: 7 searches in all, at depth 16 with one line.
    expect(h.engines.searches).toHaveLength(7);
    expect(new Set(h.engines.searches.map((s) => s.fen)).size).toBe(7);
    expect(h.engines.searches.every((s) => s.depth === 16 && s.multiPv === 1)).toBe(true);
  });

  it("runs engines in parallel, up to the configured number", async () => {
    h.engines.setLatency(5);
    await syncAndSettle();
    expect(h.engines.maxInFlight).toBe(4);
  });

  it("deep-checks only the positions around a suspicious move", async () => {
    // After 3.Bc4 the engine says Black is winning: White's 3.Bc4 loses ~0.31 Expected Points.
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 });
    await syncAndSettle();

    const deep = h.engines.searches.filter((s) => s.depth === 20);
    // Before 3.Bc4: the two best moves. After it (also before Black's reply, a possible Miss): one deep line.
    // Black's reply 3...Bc5 then "loses" the advantage too, so the position after it gets a deep line as well.
    expect(deep.map((s) => s.multiPv).sort()).toEqual([1, 2, 2]);
    expect(h.engines.searches.filter((s) => s.depth === 16)).toHaveLength(7);
  });

  it("does not repeat work for games already analysed", async () => {
    await syncAndSettle();
    const before = h.engines.searches.length;
    await post("/api/analysis/apply", { scope: { kind: "days", days: 60 } });
    await h.analysisIdle();
    expect(h.engines.searches.length).toBe(before);
  });
});

describe("choosing the scope", () => {
  it("estimates games, positions and time before anything starts", async () => {
    await syncAndSettle();
    const res = await post("/api/analysis/estimate", { scope: { kind: "games", count: 5 } });
    expect(res.json()).toMatchObject({ games: 5, toAnalyse: 2, positions: 14 });
    expect(res.json().seconds).toBeGreaterThan(0);

    // Re-analysing at the same depths has nothing more to do for the games already analysed.
    const re = await post("/api/analysis/estimate", { scope: { kind: "games", count: 5 }, reanalyse: true });
    expect(re.json()).toMatchObject({ games: 5, toAnalyse: 2, positions: 14 });
    expect(await gameStatuses()).toMatchObject({ "1001": null, "1004": null }); // estimating starts nothing
  });

  it("counts only games not yet analysed at the current depths when estimating a re-analysis", async () => {
    await syncAndSettle(); // 3001, 2004 and 2001 analysed at depths 16/20
    const scope = { scope: { kind: "games", count: 5 } };
    const re = (await post("/api/analysis/estimate", { ...scope, reanalyse: true })).json();
    expect(re).toMatchObject({ games: 5, toAnalyse: 2, positions: 14 }); // only 1004 and 1001

    await h.saveSettings({ engineDepth: 18 }); // a deeper pass 1: every game needs it again
    expect((await post("/api/analysis/estimate", { ...scope, reanalyse: true })).json()).toMatchObject({ toAnalyse: 5, positions: 35 });
    await h.saveSettings({ engineDepth: 12 }); // shallower than what is stored: nothing to redo
    expect((await post("/api/analysis/estimate", { ...scope, reanalyse: true })).json()).toMatchObject({ toAnalyse: 2 });
    await h.saveSettings({ engineDepth: 16, deepDepth: 22 }); // a deeper pass 2 alone counts too
    expect((await post("/api/analysis/estimate", { ...scope, reanalyse: true })).json()).toMatchObject({ toAnalyse: 5 });
  });

  it("re-analyses only the games not yet analysed at the current depths", async () => {
    await syncAndSettle(); // 3001, 2004 and 2001 analysed at the current depths
    await post("/api/analysis/pause"); // so whatever gets queued stays visible
    await post("/api/analysis/reanalyse", { scope: { kind: "all" } });
    expect(await gameStatuses()).toEqual({ "3001": "done", "2004": "done", "2001": "done", "1004": "queued", "1001": "queued" });
    await post("/api/analysis/resume");
    await h.analysisIdle();
    expect(Object.values(await gameStatuses()).every((s) => s === "done")).toBe(true);
  });

  it("doesn't learn its pace from positions answered from the cache", async () => {
    await syncAndSettle(); // 3 games analysed; 1004 and 1001 (outside the scope) not yet
    const all = { scope: { kind: "all" } };
    const before = (await post("/api/analysis/estimate", all)).json();
    expect(before).toMatchObject({ toAnalyse: 2, positions: 14 });
    // Reanalysing all 5 games (35 positions) finds every position already evaluated: no engine work at all.
    const searches = h.engines.searches.length;
    await post("/api/analysis/reanalyse", all);
    await h.analysisIdle();
    expect(h.engines.searches.length).toBe(searches);
    // Forget that 1004 and 1001 were analysed, to ask the same question again: the pace must be unchanged.
    const forget = h.db.prepare("DELETE FROM game_analysis WHERE url = ?");
    for (const id of ["1004", "1001"]) forget.run(url(id));
    expect((await post("/api/analysis/estimate", all)).json()).toMatchObject({ positions: 14, seconds: before.seconds });
  });

  it("analyses a wider scope once applied", async () => {
    await syncAndSettle();
    await post("/api/analysis/apply", { scope: { kind: "all" } });
    await h.analysisIdle();
    expect(Object.values(await gameStatuses())).toEqual(["done", "done", "done", "done", "done"]);
    expect(await status()).toMatchObject({ scope: { kind: "all" }, inScope: 5, analysedInScope: 5 });
  });

  it("selects by date range", async () => {
    await syncAndSettle();
    await post("/api/analysis/apply", { scope: { kind: "range", from: 1790000000, to: 1790000301 } });
    await h.analysisIdle();
    expect(await gameStatuses()).toMatchObject({ "1001": "done", "1004": "done" });
  });

  it("keeps existing analysis when the scope narrows, and drops queued games outside it", async () => {
    await syncAndSettle();
    h.engines.setLatency(30);
    await post("/api/analysis/pause");
    await post("/api/analysis/apply", { scope: { kind: "all" } }); // queues 1001 and 1004
    await post("/api/analysis/apply", { scope: { kind: "games", count: 1 } });
    expect(await gameStatuses()).toEqual({ "3001": "done", "2004": "done", "2001": "done", "1004": null, "1001": null });
  });

  it("queues newly synced games that fall inside the scope", async () => {
    await syncAndSettle();
    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    h.chessCom.setMonth(dec, [base, { ...base, url: url("3002"), end_time: 1795100000 }]);
    await syncAndSettle();
    expect((await gameStatuses())["3002"]).toBe("done");
  });

  it.each([{}, { kind: "days", days: 0 }, { kind: "games", count: 2.5 }, { kind: "range", from: 10, to: 5 }, { kind: "x" }])(
    "rejects a bad scope %j",
    async (scope) => {
      expect((await post("/api/analysis/estimate", { scope })).statusCode).toBe(400);
      expect((await post("/api/analysis/apply", { scope })).statusCode).toBe(400);
    },
  );
});

describe("progress, pause and errors", () => {
  it("reports progress and marks the game being analysed", async () => {
    h.engines.setLatency(20);
    await post("/api/sync");
    await new Promise((r) => setTimeout(r, 10));
    const s = await status();
    expect(s.running).toBe(true);
    expect(s.total).toBe(3);
    expect(s.secondsLeft).toBeGreaterThan(0);
    expect(Object.values(await gameStatuses())).toContain("analysing");
    await h.analysisIdle();
  });

  it("pauses, stays paused across a restart, and resumes", async () => {
    h.engines.setLatency(10);
    await post("/api/sync");
    await post("/api/analysis/pause");
    await h.analysisIdle();
    const paused = await status();
    expect(paused).toMatchObject({ paused: true, running: false });
    expect(paused.analysedInScope).toBeLessThan(3);

    await h.restart();
    await h.analysisIdle();
    expect(await status()).toMatchObject({ paused: true, running: false });

    await post("/api/analysis/resume");
    await h.analysisIdle();
    expect(await status()).toMatchObject({ paused: false, analysedInScope: 3 });
  });

  it("stops with an error when the engine fails, and retries on resume", async () => {
    h.engines.fail("Stockfish not found at /nowhere");
    await syncAndSettle();
    expect((await status()).error).toBe("Stockfish not found at /nowhere");
    expect(Object.values(await gameStatuses()).filter((s) => s === "done")).toHaveLength(0);

    h.engines.fail(null);
    await post("/api/analysis/resume");
    await h.analysisIdle();
    expect(await status()).toMatchObject({ error: null, analysedInScope: 3 });
  });

  it("marks a game it cannot read as failed and carries on", async () => {
    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    h.chessCom.setMonth(dec, [{ ...base, pgn: "1. e4 e5 2. Ke3 Qxz9" }]);
    await syncAndSettle();
    expect(await gameStatuses()).toMatchObject({ "3001": "failed", "2004": "done", "2001": "done" });
  });
});

describe("on demand and re-analysis", () => {
  it("analyses one game outside the scope on request", async () => {
    await syncAndSettle();
    expect((await post("/api/analysis/game", { url: url("1001") })).statusCode).toBe(200);
    await h.analysisIdle();
    expect(await gameStatuses()).toMatchObject({ "1001": "done", "1004": null });
    expect((await post("/api/analysis/game", { url: url("9999") })).statusCode).toBe(404);
  });

  it("re-analyses a scope at new depths only when asked", async () => {
    await syncAndSettle();
    await h.saveSettings({ engineDepth: 18, deepDepth: 22 });
    await h.analysisIdle();
    expect(h.engines.searches.some((s) => s.depth === 18)).toBe(false); // changing depth alone does nothing

    await post("/api/analysis/reanalyse", { scope: { kind: "games", count: 1 } });
    await h.analysisIdle();
    expect(h.engines.searches.filter((s) => s.depth === 18)).toHaveLength(7);
    expect(await gameStatuses()).toMatchObject({ "3001": "done" });
  });
});

describe("persistence", () => {
  it("keeps analysis across a restart without redoing it", async () => {
    await syncAndSettle();
    const searches = h.engines.searches.length;
    await h.restart();
    await h.analysisIdle();
    expect(await gameStatuses()).toMatchObject(Object.fromEntries(IN_DEFAULT_SCOPE.map((id) => [id, "done"])));
    expect(h.engines.searches.length).toBe(searches);
  });
});
