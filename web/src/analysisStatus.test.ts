import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AnalysisStatus } from "../../server/analysis.ts";
import { publishAnalysisStatus, subscribeAnalysisStatus } from "./analysisStatus.ts";

const status = (over: Partial<AnalysisStatus> = {}): AnalysisStatus => ({
  scope: { kind: "days", days: 30 },
  inScope: 10,
  analysedInScope: 4,
  paused: false,
  heldForReview: false,
  running: true,
  done: 4,
  total: 10,
  current: null,
  secondsLeft: 60,
  error: null,
  ...over,
});

let fetches = 0;
beforeEach(() => {
  vi.useFakeTimers();
  fetches = 0;
  vi.stubGlobal("fetch", async () => {
    fetches++;
    return { json: async () => status({ done: 4 + fetches }) };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shared analysis status", () => {
  it("asks the server once for everyone watching, every second while analysing, and stops when nobody watches", async () => {
    const a = vi.fn();
    const b = vi.fn();
    const stopA = subscribeAnalysisStatus(a);
    const stopB = subscribeAnalysisStatus(b);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetches).toBe(1);
    expect(a).toHaveBeenLastCalledWith(expect.objectContaining({ done: 5 }));
    expect(b).toHaveBeenLastCalledWith(expect.objectContaining({ done: 5 }));

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetches).toBe(2);

    stopA();
    stopB();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetches).toBe(2);
  });

  it("passes on a status an action already received, without waiting for the next poll", async () => {
    const a = vi.fn();
    const stop = subscribeAnalysisStatus(a);
    await vi.advanceTimersByTimeAsync(0);
    publishAnalysisStatus(status({ paused: true }));
    expect(a).toHaveBeenLastCalledWith(expect.objectContaining({ paused: true }));
    stop();
  });
});
