import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import type { AnalysisStatus } from "../../server/analysis.ts";
import { ProgressCard, ScopePicker, WorkButton, draftFromScope, incompleteReason, scopeFromDraft, type ScopeDraft } from "./Analysis.tsx";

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
    const out = html(<ProgressCard status={{ ...idle, running: true, done: 12, total: 40, secondsLeft: 480 }} busy={null} onAct={noop} />);
    expect(out).toContain("Analysing 12/40 · about 8 min left"); // the sidebar's own words
    expect(out).toMatch(/role="progressbar"[^>]*aria-valuenow="30"/);
    expect(out).toMatch(/<button[^>]*>.*Pause<\/button>/);
  });

  it("shows a paused run with a Resume button", () => {
    const out = html(<ProgressCard status={{ ...idle, running: true, paused: true, done: 12, total: 40, analysedInScope: 100 }} busy={null} onAct={noop} />);
    expect(out).toContain("Paused · 100/164 analysed");
    expect(out).toMatch(/<button[^>]*>.*Resume<\/button>/);
  });

  it("says when everything in the scope is analysed", () => {
    const out = html(<ProgressCard status={idle} busy={null} onAct={noop} />);
    expect(out).toContain("All 164 games analysed");
    expect(out).toContain("Covering the last 30 days.");
    expect(out).not.toContain("Pause");
  });

  it("says when analysis is paused with nothing running, so new games wait, and offers Resume", () => {
    const out = html(<ProgressCard status={{ ...idle, paused: true }} busy={null} onAct={noop} />);
    expect(out).toContain("Analysis is paused");
    expect(out).not.toContain("New games are analysed automatically");
    expect(out).toMatch(/<button[^>]*>.*Resume<\/button>/);
  });

  it("says when it's on hold for a review, as the sidebar does", () => {
    const out = html(<ProgressCard status={{ ...idle, running: true, heldForReview: true, done: 3, total: 9 }} busy={null} onAct={noop} />);
    expect(out).toContain("On hold while you review");
  });

  it("spins the button whose action is running, and stops a second click", () => {
    const out = html(<ProgressCard status={{ ...idle, running: true, done: 12, total: 40 }} busy="pause" onAct={noop} />);
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*><svg[^>]*class="[^"]*\bspinner\b/);
  });

  it("shows why analysis stopped, with a way to try again", () => {
    const out = html(<ProgressCard status={{ ...idle, error: "Stockfish not found" }} busy={null} onAct={noop} />);
    expect(out).toContain("Analysis stopped: Stockfish not found");
    expect(out).toContain("Try again");
  });
});

describe("ScopePicker", () => {
  const draft: ScopeDraft = { kind: "games", days: 30, count: 100, from: undefined, to: undefined };

  it("is a segmented row of toggle buttons for the four kinds of selection, the current one pressed", () => {
    const out = html(<ScopePicker draft={draft} onChange={noop} />);
    expect(out).toMatch(/class="segmented" role="group" aria-label="Which games"/);
    for (const label of ["Last N days", "Last N games", "Date range", "All games"]) expect(out).toContain(`>${label}</button>`);
    expect(out).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Last N games<\/button>/);
  });

  it("keeps a saved day count that isn't one of the choices selectable", () => {
    const out = html(<ScopePicker draft={{ ...draft, kind: "days", days: 45 }} onChange={noop} />);
    expect(out).toMatch(/<button[^>]*aria-pressed="true"[^>]*>45 days<\/button>/);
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

describe("incomplete selections", () => {
  it("say why there's no estimate yet", () => {
    const base: ScopeDraft = { kind: "games", days: 30, count: 0, from: undefined, to: undefined };
    expect(incompleteReason(base)).toBe("Choose how many games.");
    expect(incompleteReason({ ...base, kind: "range", from: 300, to: 200 })).toBe("The end date is before the start date.");
    expect(incompleteReason({ ...base, count: 5 })).toBeNull();
  });
});

describe("WorkButton", () => {
  it("shows a spinner and refuses clicks while its action runs", () => {
    expect(html(<WorkButton working={false} disabled={false} onClick={noop}>Analyse these games</WorkButton>)).toMatch(/<button type="button" class="with-icon">Analyse these games<\/button>/);
    const busy = html(<WorkButton working disabled onClick={noop}>Analyse these games</WorkButton>);
    expect(busy).toMatch(/<svg[^>]*class="[^"]*\bspinner\b/);
    expect(busy).toMatch(/disabled=""/);
  });
});
