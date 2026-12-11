import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { Sidebar, analysisSummary } from "./Sidebar.tsx";
import type { AnalysisStatus } from "../../server/analysis.ts";

const idle: AnalysisStatus = {
  scope: { kind: "days", days: 30 },
  inScope: 164,
  analysedInScope: 164,
  paused: false,
  heldForReview: false,
  running: false,
  done: 0,
  total: 0,
  current: null,
  secondsLeft: null,
  error: null,
};
const tools = {
  stockfish: { ok: true, detail: "Stockfish 19 is ready." },
  ollama: { ok: false, detail: "Ollama is not reachable." },
};
const html = (el: React.ReactElement) => renderToString(el).replaceAll("<!-- -->", "");

describe("Sidebar", () => {
  it("links each section, marking the current one", () => {
    const out = html(<Sidebar screen="analysis" analysis={idle} tools={tools} />);
    expect(out).toMatch(/<a[^>]*href="#\/games"[^>]*>.*Games<\/span><\/a>/);
    expect(out).toMatch(/<a[^>]*href="#\/analysis"[^>]*aria-current="page"/);
    expect(out).toMatch(/<a[^>]*href="#\/settings"/);
    expect(out).toContain("My Chess Coach");
  });

  it("puts Training right after Games", () => {
    const out = html(<Sidebar screen="training" analysis={idle} tools={tools} />);
    const order = ["games", "training", "analysis", "settings"].map((s) => out.indexOf(`href="#/${s}"`));
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
    expect(out).toMatch(/<a[^>]*href="#\/training"[^>]*aria-current="page"[^>]*>.*?Training<\/span><\/a>/);
  });

  it("counts Game Review as part of Games", () => {
    expect(html(<Sidebar screen="review" analysis={idle} tools={tools} />)).toMatch(/<a[^>]*href="#\/games"[^>]*aria-current="page"/);
  });

  it("shows each tool's status as a dot that opens Settings", () => {
    const out = html(<Sidebar screen="games" analysis={idle} tools={tools} />);
    expect(out).toMatch(/<a href="#\/settings" class="tool-dot ok" title="Stockfish: Stockfish 19 is ready\.">/);
    expect(out).toMatch(/<a href="#\/settings" class="tool-dot off" title="Ollama: Ollama is not reachable\.">/);
  });

  it("marks a missing Stockfish in red, as Settings does: the coach needs it; Ollama is optional", () => {
    const noStockfish = { ...tools, stockfish: { ok: false, detail: "Stockfish not found." } };
    expect(html(<Sidebar screen="games" analysis={idle} tools={noStockfish} />)).toMatch(/class="tool-dot missing"/);
  });

  it("shows analysis progress, with a ring for the collapsed sidebar", () => {
    const running = { ...idle, running: true, done: 12, total: 40, secondsLeft: 480 };
    const out = html(<Sidebar screen="games" analysis={running} tools={tools} />);
    expect(out).toContain("Analysing 12/40 · about 8 min left");
    expect(out).toMatch(/<svg[^>]*class="progress-ring"[^>]*aria-label="30% analysed"/);
  });
});

describe("analysis summary", () => {
  it("says what background analysis is doing in a few words", () => {
    expect(analysisSummary(idle)).toEqual({ text: "All 164 games analysed", fraction: 1 });
    expect(analysisSummary({ ...idle, analysedInScope: 100 })).toEqual({ text: "100/164 games analysed", fraction: 100 / 164 });
    expect(analysisSummary({ ...idle, paused: true, analysedInScope: 100 }).text).toBe("Paused · 100/164 analysed");
    expect(analysisSummary({ ...idle, running: true, heldForReview: true, done: 3, total: 9 }).text).toBe("On hold while you review");
    expect(analysisSummary({ ...idle, error: "Stockfish not found" }).text).toBe("Analysis stopped");
    expect(analysisSummary({ ...idle, running: true, done: 0, total: 5, secondsLeft: null }).text).toBe("Analysing 0/5");
    expect(analysisSummary(null)).toEqual({ text: "Checking analysis…", fraction: 0 });
    expect(analysisSummary({ ...idle, inScope: 0, analysedInScope: 0 }).text).toBe("No games to analyse");
  });
});
