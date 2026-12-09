import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Fixture Imported Games (end_time → id): 1790000000 1001, 1790000300 1004, 1792000000 2001 (unrated),
// 1792000300 2004, 1795000000 3001.

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
  await h.app.inject({ method: "POST", url: "/api/sync" });
});
afterEach(() => h.cleanup());

const get = (url: string) => h.app.inject({ method: "GET", url });
const ids = (body: { games: { url: string }[] }) => body.games.map((g) => g.url.split("/").pop());

describe("game list paging", () => {
  it("returns 20 games by default, with the total", async () => {
    const body = (await get("/api/games")).json();
    expect(body.total).toBe(5);
    expect(ids(body)).toEqual(["3001", "2004", "2001", "1004", "1001"]);
  });

  it("pages with limit and offset, newest first", async () => {
    expect(ids((await get("/api/games?limit=2")).json())).toEqual(["3001", "2004"]);
    expect(ids((await get("/api/games?limit=2&offset=2")).json())).toEqual(["2001", "1004"]);
    const last = (await get("/api/games?limit=2&offset=4")).json();
    expect(ids(last)).toEqual(["1001"]);
    expect(last.total).toBe(5);
  });

  it.each(["limit=0", "limit=101", "limit=abc", "offset=-1", "from=yesterday", "to=1.5"])(
    "rejects a bad query (%s)",
    async (q) => {
      expect((await get(`/api/games?${q}`)).statusCode).toBe(400);
    },
  );
});

describe("game list date range", () => {
  it("keeps games from `from` (inclusive) up to `to` (exclusive)", async () => {
    const body = (await get("/api/games?from=1790000300&to=1795000000")).json();
    expect(ids(body)).toEqual(["2004", "2001", "1004"]);
    expect(body.total).toBe(3);
  });

  it("supports an open-ended range", async () => {
    expect(ids((await get("/api/games?from=1792000000")).json())).toEqual(["3001", "2004", "2001"]);
    expect(ids((await get("/api/games?to=1792000000")).json())).toEqual(["1004", "1001"]);
  });

  it("pages within a range", async () => {
    const body = (await get("/api/games?from=1790000300&limit=2&offset=2")).json();
    expect(ids(body)).toEqual(["2001", "1004"]);
    expect(body.total).toBe(4);
  });
});

describe("rating history", () => {
  it("lists the rating of every rated game, oldest first", async () => {
    expect((await get("/api/ratings")).json()).toEqual([
      { endTime: 1790000000, rating: 612, result: "win" },
      { endTime: 1790000300, rating: 618, result: "draw" },
      { endTime: 1792000300, rating: 625, result: "draw" },
      { endTime: 1795000000, rating: 630, result: "win" },
    ]);
  });

  it("is empty without a username", async () => {
    await h.saveSettings({ chessComUsername: "" });
    expect((await get("/api/ratings")).json()).toEqual([]);
    expect((await get("/api/games")).json()).toEqual({ total: 0, games: [] });
  });
});
