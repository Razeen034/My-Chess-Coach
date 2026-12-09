import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { testHarness } from "./fixtures/testApp.ts";
import { stockfishLive } from "./live.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const FOOLS_MATE = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
});
afterEach(() => h.cleanup());

type View = {
  done: boolean;
  depth: number;
  lines: { san: string; pvSan: string[]; winPercent: number }[];
  whiteWinPercent: number;
  terminal: string | null;
  sideToMove: string;
};
const live = async (fen: string) => {
  const res = await h.app.inject({ method: "GET", url: `/api/live?fen=${encodeURIComponent(fen)}` });
  const events = res.body
    .split("\n\n")
    .filter((e) => e.startsWith("data: "))
    .map((e) => JSON.parse(e.slice(6)) as View);
  return { res, events };
};

describe("Game Review engine (streamed)", () => {
  it("streams improving top-3 moves, then a final result", async () => {
    const { res, events } = await live(START);
    expect(res.headers["content-type"]).toBe("text/event-stream");
    expect(events.map((e) => [e.depth, e.done])).toEqual([
      [10, false],
      [20, false],
      [20, true],
    ]);
    const last = events.at(-1)!;
    expect(last.sideToMove).toBe("white");
    expect(last.lines).toHaveLength(3);
    expect(last.lines[0]).toMatchObject({ san: "a3", pvSan: ["a3"], winPercent: 50 });
    expect(last.whiteWinPercent).toBe(50);
  });

  it("uses the review settings: top 3, the configured cores and seconds", async () => {
    await live(START);
    expect(h.engines.liveRequests[0]).toMatchObject({ multiPv: 3, threads: 2, movetimeMs: 1000 });
  });

  it("gives win % from the side to move, and White's for the evaluation bar", async () => {
    h.engines.scoreAfter(["e4"], { cp: -300 }); // Black to move and 3 pawns down
    const last = (await live(AFTER_E4)).events.at(-1)!;
    expect(last.sideToMove).toBe("black");
    expect(last.lines[0]!.winPercent).toBeLessThan(30);
    expect(last.whiteWinPercent).toBeGreaterThan(70);
  });

  it("saves finished results and serves them instantly next time", async () => {
    await live(START);
    const again = await live(START);
    expect(again.events).toHaveLength(1);
    expect(again.events[0]).toMatchObject({ done: true, depth: 20 });
    expect(h.engines.liveRequests).toHaveLength(1);
  });

  it("stops an older search when a newer one starts, and doesn't save the cut-short one", async () => {
    h.engines.setLiveStep(300);
    const first = live(START);
    await new Promise((r) => setTimeout(r, 20));
    const second = live(AFTER_E4);
    const [a, b] = await Promise.all([first, second]);
    expect(a.events.every((e) => !e.done)).toBe(true);
    expect(b.events.at(-1)!.done).toBe(true);

    h.engines.setLiveStep(0);
    await live(START); // not saved before, so searched again
    expect(h.engines.liveRequests).toHaveLength(3);
  });

  it("reports game-over positions without asking the engine", async () => {
    const { events } = await live(FOOLS_MATE);
    expect(events).toEqual([expect.objectContaining({ terminal: "checkmate", done: true, whiteWinPercent: 0, lines: [] })]);
    expect(h.engines.liveRequests).toHaveLength(0);
  });

  it("rejects a missing or invalid position", async () => {
    expect((await h.app.inject({ method: "GET", url: "/api/live" })).statusCode).toBe(400);
    expect((await live("not a fen")).res.statusCode).toBe(400);
  });

  it("pauses background analysis while reviewing", async () => {
    await live(START);
    const status = (await h.app.inject({ method: "GET", url: "/api/analysis" })).json();
    expect(status.heldForReview).toBe(true);

    await h.app.inject({ method: "POST", url: "/api/sync" });
    await h.analysisIdle();
    const after = (await h.app.inject({ method: "GET", url: "/api/analysis" })).json();
    expect(after.analysedInScope).toBe(0); // queued, waiting for the review to end
    expect(h.engines.searches).toHaveLength(0);
  });
});

const STOCKFISH = ["/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish"].find(existsSync);

describe.skipIf(!STOCKFISH)("real Stockfish, streamed", () => {
  it("streams deepening snapshots with 3 lines and can be stopped early", async () => {
    const s = stockfishLive(STOCKFISH!);
    const depths: number[] = [];
    const full = await s.search({ fen: START, multiPv: 3, threads: 2, hashMb: 64, movetimeMs: 400 }, (snap) => {
      depths.push(snap.depth);
      expect(snap.lines).toHaveLength(3);
    });
    expect(full.stopped).toBe(false);
    expect(depths.length).toBeGreaterThan(3);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));

    const pending = s.search({ fen: START, multiPv: 3, threads: 2, hashMb: 64, movetimeMs: 10_000 }, () => {});
    setTimeout(() => s.stop(), 100);
    const t0 = Date.now();
    const cut = await pending;
    expect(cut.stopped).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
    s.close();
  });
});
