import { describe, it, expect } from "vitest";
import { parseRoute, routeHash } from "./route.ts";

const GAME = "https://www.chess.com/game/live/123456";

describe("screen addresses", () => {
  it("reads each screen's address", () => {
    expect(parseRoute("#/games")).toEqual({ screen: "games" });
    expect(parseRoute("#/analysis")).toEqual({ screen: "analysis" });
    expect(parseRoute("#/settings")).toEqual({ screen: "settings" });
    expect(parseRoute("#/training")).toEqual({ screen: "training" });
    expect(parseRoute(`#/review/${encodeURIComponent(GAME)}/14`)).toEqual({ screen: "review", url: GAME, ply: 14 });
  });

  it("opens a review at its start when the move is missing or unreadable", () => {
    expect(parseRoute(`#/review/${encodeURIComponent(GAME)}`)).toEqual({ screen: "review", url: GAME, ply: 0 });
    expect(parseRoute(`#/review/${encodeURIComponent(GAME)}/x`)).toEqual({ screen: "review", url: GAME, ply: 0 });
  });

  it("falls back to Games for an empty or unknown address", () => {
    expect(parseRoute("")).toEqual({ screen: "games" });
    expect(parseRoute("#/")).toEqual({ screen: "games" });
    expect(parseRoute("#/nowhere")).toEqual({ screen: "games" });
    expect(parseRoute("#/review/")).toEqual({ screen: "games" });
  });

  it("writes addresses that read back the same", () => {
    for (const route of [
      { screen: "games" },
      { screen: "analysis" },
      { screen: "settings" },
      { screen: "training" },
      { screen: "review", url: GAME, ply: 0 },
      { screen: "review", url: GAME, ply: 37 },
    ] as const) {
      expect(parseRoute(routeHash(route))).toEqual(route);
    }
    expect(routeHash({ screen: "settings" })).toBe("#/settings");
  });
});
