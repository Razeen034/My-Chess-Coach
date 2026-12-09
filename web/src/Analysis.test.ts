import { describe, it, expect } from "vitest";
import { describeScope, formatDuration } from "./Analysis.tsx";

describe("formatDuration", () => {
  it.each([
    [3, "a few seconds"],
    [45, "under a minute"],
    [150, "about 2 min 30 s"],
    [540, "about 9 min"],
    [4800, "about 1 h 20 min"],
    [3600 * 6, "about 6 h"],
  ])("%i s → %s", (s, text) => expect(formatDuration(s)).toBe(text));
});

describe("describeScope", () => {
  it("names each kind of scope", () => {
    expect(describeScope({ kind: "days", days: 60 })).toBe("the last 60 days");
    expect(describeScope({ kind: "days", days: 365 })).toBe("the last year");
    expect(describeScope({ kind: "games", count: 100 })).toBe("the last 100 games");
    expect(describeScope({ kind: "all" })).toBe("all games");
  });
});
