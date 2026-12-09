import { describe, it, expect } from "vitest";
import { niceStep, timeTicks } from "./RatingChart.tsx";
import { endOfDayExclusive, fromInputValue, presetRange, PRESETS, rangeQuery, toInputValue } from "./dateRange.ts";

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime() / 1000;

describe("niceStep", () => {
  it.each([
    [40, 10],
    [120, 25],
    [240, 50],
    [480, 100],
    [900, 200],
  ])("span %i → step %i", (span, step) => expect(niceStep(span)).toBe(step));
});

describe("timeTicks", () => {
  it("labels years over a multi-year span", () => {
    expect(timeTicks(at(2021, 2, 25), at(2026, 12, 9)).map((t) => t.label)).toEqual([
      "2022", "2023", "2024", "2025", "2026",
    ]);
  });

  it("uses months for a few months", () => {
    const labels = timeTicks(at(2026, 9, 10), at(2026, 12, 9)).map((t) => t.label);
    expect(labels).toHaveLength(3); // Oct, Nov, Dec
  });

  it("uses days for a short span", () => {
    expect(timeTicks(at(2026, 12, 1), at(2026, 12, 5))).toHaveLength(4);
  });
});

describe("date ranges", () => {
  it("round-trips a date input value", () => {
    expect(toInputValue(fromInputValue("2026-03-07"))).toBe("2026-03-07");
    expect(fromInputValue("")).toBeUndefined();
  });

  it("makes 'Last 30 days' start 29 midnights before today", () => {
    const r = presetRange(PRESETS[0]!, new Date(2026, 11, 9, 15, 30));
    expect(toInputValue(r.from)).toBe("2026-11-10");
    expect(r.to).toBeUndefined();
  });

  it("'All time' is open on both ends", () => {
    expect(presetRange(PRESETS.find((p) => p.id === "all")!)).toEqual({});
  });

  it("an inclusive 'to' day ends at the next midnight", () => {
    expect(endOfDayExclusive(at(2026, 12, 9))).toBe(at(2026, 12, 10));
  });

  it("builds the query string", () => {
    expect(rangeQuery({ from: 10, to: 20 })).toBe("from=10&to=20");
    expect(rangeQuery({})).toBe("");
  });
});
