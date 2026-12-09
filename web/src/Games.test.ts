import { describe, it, expect } from "vitest";
import { formatTimeControl } from "./Games.tsx";

describe("formatTimeControl", () => {
  it.each([
    ["600", "10 min"],
    ["600+5", "10 | 5"],
    ["900+10", "15 | 10"],
    ["1200", "20 min"],
    ["weird", "weird"],
  ])("%s → %s", (tc, shown) => expect(formatTimeControl(tc)).toBe(shown));
});
