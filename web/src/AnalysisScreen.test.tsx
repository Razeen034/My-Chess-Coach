import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import type { AnalysisStatus } from "../../server/analysis.ts";
import { AnalyseButton, ProgressCard, ScopePicker, draftFromScope, scopeFromDraft, type ScopeDraft } from "./Analysis.tsx";

const html = (el: React.ReactElement) => renderToString(el).replaceAll("<!-- -->", "");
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
const noop = () => {};

describe("the scope picker's selection", () => {
  it("turns each kind of selection into a scope", () => {
    const base: ScopeDraft = { kind: "days", days: 30, count: 100, from: undefined, to: undefined };
    expect(scopeFromDraft(base)).toEqual({ kind: "days", days: 30 });
    expect(scopeFromDraft({ ...base, kind: "games", count: 250 })).toEqual({ kind: "games", count: 250 });
    expect(scopeFromDraft({ ...base, kind: "all" })).toEqual({ kind: "all" });
    expect(scopeFromDraft({ ...base, kind: "range", from: 100, to: 200 })).toEqual({ kind: "range", from: 100, to: 200 });
  });

  it("has no scope while a choice is incomplete or impossible", () => {
    const base: ScopeDraft = { kind: "games", days: 30, count: 0, from: undefined, to: undefined };
    expect(scopeFromDraft(base)).toBeNull(); // no number of games yet
    expect(scopeFromDraft({ ...base, kind: "range", from: 300, to: 200 })).toBeNull(); // ends before it starts
  });

  it("starts from the scope being analysed", () => {
    for (const scope of [{ kind: "days", days: 90 }, { kind: "games", count: 500 }, { kind: "all" }, { kind: "range", from: 1, to: 2 }] as const) {
      expect(scopeFromDraft(draftFromScope(scope))).toEqual(scope);
    }
  });
});

describe("ProgressCard", () => {
  it("shows a run's progress with time left and a Pause button", () => {
    const out = html(<ProgressCard status={{ ...idle, running: true, done: 12, total: 40, secondsLeft: 480 }} busy={false} onAct={noop} />);
    expect(out).toContain("Analysing · 12 of 40 games done"); // finished games, as the sidebar counts them
    expect(out).toContain("about 8 min left");
    expect(out).toMatch(/role="progressbar"[^>]*aria-valuenow="30"/);
    expect(out).toMatch(/<button[^>]*>.*Pause<\/button>/);
  });

  it("shows a paused run with a Resume button", () => {
    const out = html(<ProgressCard status={{ ...idle, running: true, paused: true, done: 12, total: 40 }} busy={false} onAct={noop} />);
    expect(out).toContain("Paused · 12 of 40 games done");
    expect(out).toMatch(/<button[^>]*>.*Resume<\/button>/);
  });

  it("says when everything in the scope is analysed", () => {
    const out = html(<ProgressCard status={idle} busy={false} onAct={noop} />);
    expect(out).toContain("All 164 games from the last 30 days are analysed");
    expect(out).not.toContain("Pause");
  });

  it("says when analysis is paused with nothing running, so new games wait, and offers Resume", () => {
    const out = html(<ProgressCard status={{ ...idle, paused: true }} busy={false} onAct={noop} />);
    expect(out).toContain("Analysis is paused");
    expect(out).not.toContain("New games are analysed automatically");
    expect(out).toMatch(/<button[^>]*>.*Resume<\/button>/);
  });

  it("shows why analysis stopped, with a way to try again", () => {
    const out = html(<ProgressCard status={{ ...idle, error: "Stockfish not found" }} busy={false} onAct={noop} />);
    expect(out).toContain("Analysis stopped: Stockfish not found");
    expect(out).toContain("Try again");
  });
});

describe("ScopePicker", () => {
  const draft: ScopeDraft = { kind: "games", days: 30, count: 100, from: undefined, to: undefined };

  it("is a segmented control of the four kinds of selection, the current one checked", () => {
    const out = html(<ScopePicker draft={draft} onChange={noop} />);
    expect(out).toMatch(/role="radiogroup" aria-label="Which games"/);
    for (const label of ["Last N days", "Last N games", "Date range", "All games"]) expect(out).toContain(`>${label}</button>`);
    expect(out).toMatch(/<button[^>]*role="radio"[^>]*aria-checked="true"[^>]*>Last N games<\/button>/);
  });

  it("offers the choices of the selected kind", () => {
    const games = html(<ScopePicker draft={draft} onChange={noop} />);
    for (const n of [50, 100, 200, 500]) expect(games).toContain(`>${n}</button>`);
    expect(games).toMatch(/<button[^>]*aria-pressed="true"[^>]*>100<\/button>/);
    const days = html(<ScopePicker draft={{ ...draft, kind: "days" }} onChange={noop} />);
    expect(days).toContain(">90 days</button>");
    const range = html(<ScopePicker draft={{ ...draft, kind: "range" }} onChange={noop} />);
    expect(range).toMatch(/type="date"/);
  });
});

describe("AnalyseButton", () => {
  it("is the screen's one main button, with a spinner while it works", () => {
    expect(html(<AnalyseButton busy={false} onClick={noop} label="Analyse these games" />)).toMatch(/<button type="button" class="with-icon">Analyse these games<\/button>/);
    const busy = html(<AnalyseButton busy onClick={noop} label="Analyse these games" />);
    expect(busy).toMatch(/<svg[^>]*class="[^"]*\bspinner\b/);
    expect(busy).toMatch(/disabled=""/);
  });
});
