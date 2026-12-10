import { useEffect, useState } from "react";
import { LoaderCircle, Pause, Play } from "lucide-react";
import type { AnalysisStatus, Estimate, Scope } from "../../server/analysis.ts";
import { endOfDayExclusive, fromInputValue, toInputValue } from "./dateRange.ts";
import { publishAnalysisStatus, useAnalysisStatus } from "./analysisStatus.ts";

export function describeScope(scope: Scope): string {
  switch (scope.kind) {
    case "all":
      return "all games";
    case "days":
      return scope.days === 365 ? "the last year" : `the last ${scope.days} days`;
    case "games":
      return `the last ${scope.count} games`;
    case "range": {
      const d = (s?: number) => (s === undefined ? "…" : new Date(s * 1000).toLocaleDateString());
      return `${d(scope.from)} – ${d(scope.to === undefined ? undefined : scope.to - 86_400)}`;
    }
  }
}

/** "about 2 min 30 s", "about 1 h 20 min", "under a minute". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return seconds < 5 ? "a few seconds" : "under a minute";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  if (h > 0) return `about ${h} h${m ? ` ${m} min` : ""}`;
  if (m < 10 && s >= 10) return `about ${m} min ${s - (s % 10)} s`;
  return `about ${m} min`;
}

/**
 * Whether to offer re-analysing a selection: only when some of its analysed games were analysed at
 * shallower depths than the current settings (those are what a re-analysis redoes; games analysed at the
 * current depths would finish at once and change nothing). Null when the selection has no analysed games.
 */
export function reanalyseOffer(
  estimate: Estimate | null,
  reEstimate: Estimate | null,
): { kind: "offer"; games: number; seconds: number } | { kind: "up-to-date" } | null {
  if (!estimate || !reEstimate || estimate.toAnalyse === estimate.games) return null;
  if (reEstimate.toAnalyse > estimate.toAnalyse) return { kind: "offer", games: reEstimate.toAnalyse, seconds: reEstimate.seconds };
  return { kind: "up-to-date" };
}

/** The scope picker's selection: its kind, with the last value chosen for each kind kept. */
export type ScopeDraft = {
  kind: Scope["kind"];
  days: number;
  count: number;
  /** Seconds since epoch; `to` exclusive (the next midnight). */
  from: number | undefined;
  to: number | undefined;
};

const KINDS: { kind: Scope["kind"]; label: string }[] = [
  { kind: "days", label: "Last N days" },
  { kind: "games", label: "Last N games" },
  { kind: "range", label: "Date range" },
  { kind: "all", label: "All games" },
];
const DAY_CHOICES = [30, 60, 90, 365];
const GAME_CHOICES = [50, 100, 200, 500];

/** The scope a selection means; null while it is incomplete (no number) or impossible (ends before it starts). */
export function scopeFromDraft(d: ScopeDraft): Scope | null {
  switch (d.kind) {
    case "days":
      return { kind: "days", days: d.days };
    case "games":
      return d.count > 0 ? { kind: "games", count: d.count } : null;
    case "range":
      return d.from !== undefined && d.to !== undefined && d.from >= d.to ? null : { kind: "range", from: d.from, to: d.to };
    case "all":
      return { kind: "all" };
  }
}

/** The selection showing `scope`, with sensible values for the other kinds. */
export function draftFromScope(scope: Scope): ScopeDraft {
  const draft: ScopeDraft = { kind: scope.kind, days: 30, count: 100, from: undefined, to: undefined };
  if (scope.kind === "days") draft.days = scope.days;
  if (scope.kind === "games") draft.count = scope.count;
  if (scope.kind === "range") Object.assign(draft, { from: scope.from, to: scope.to });
  return draft;
}

/**
 * The Analysis screen: what background analysis is doing (a progress card), which games it covers (a
 * segmented scope picker with a live estimate), and one main action. The status is the page's shared one
 * (analysisStatus.ts); an action's reply is passed on to everyone at once.
 */
export function Analysis({ enabled }: { enabled: boolean }) {
  const status = useAnalysisStatus();
  const [draft, setDraft] = useState<ScopeDraft | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [reEstimate, setReEstimate] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);

  // Until the Player changes it, the picker shows the scope being analysed.
  const shown = draft ?? (status ? draftFromScope(status.scope) : null);
  const selected = shown ? scopeFromDraft(shown) : null;
  const isActive = !!status && !!selected && JSON.stringify(selected) === JSON.stringify(status.scope);

  // Fresh estimates whenever the selection (or progress) changes.
  const selectedKey = JSON.stringify(selected);
  useEffect(() => {
    if (!enabled || !selected) {
      setEstimate(null);
      setReEstimate(null);
      return;
    }
    let cancelled = false;
    const ask = (reanalyse: boolean) =>
      fetch("/api/analysis/estimate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: selected, reanalyse }),
      }).then((r) => (r.ok ? (r.json() as Promise<Estimate>) : null));
    Promise.all([ask(false), ask(true)])
      .then(([e, re]) => {
        if (!cancelled) {
          setEstimate(e);
          setReEstimate(re);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, selectedKey, status?.analysedInScope, status?.scope]);

  const act = async (path: string, body?: object) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/analysis/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      if (res.ok) publishAnalysisStatus((await res.json()) as AnalysisStatus);
      setDraft(null);
    } finally {
      setBusy(false);
    }
  };

  if (!enabled) return null;
  const offer = reanalyseOffer(estimate, reEstimate);

  return (
    <>
      {status ? <ProgressCard status={status} busy={busy} onAct={(path) => act(path)} /> : <section className="card progress-card"><p className="hint">Checking analysis…</p></section>}

      <section className="card analysis-scope">
        <h2>Which games to analyse</h2>
        {shown && <ScopePicker draft={shown} onChange={setDraft} />}

        {estimate && (
          <div className="estimate" aria-live="polite">
            <p className="hint">
              {estimate.games.toLocaleString()} game{estimate.games === 1 ? "" : "s"} in this selection
              {estimate.toAnalyse === 0
                ? " · all analysed"
                : ` · ${estimate.toAnalyse.toLocaleString()} to analyse · ~${estimate.positions.toLocaleString()} positions · ${formatDuration(estimate.seconds)} on this Mac`}
            </p>
            <div className="actions">
              {/* Not for the selection already being worked through: pressing it again would change nothing. */}
              {(!isActive || (estimate.toAnalyse > 0 && !(status && status.total > 0))) && selected && (
                <AnalyseButton busy={busy} onClick={() => act("apply", { scope: selected })} label={isActive ? "Analyse" : "Analyse these games"} />
              )}
              {offer?.kind === "offer" && selected && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  title="Redo these games at the current depth settings"
                  onClick={() => {
                    if (confirm(`Analyse ${offer.games} games at the current depths (including ones analysed less deeply before)? This takes ${formatDuration(offer.seconds)}.`)) {
                      act("reanalyse", { scope: selected });
                    }
                  }}
                >
                  Re-analyse ({formatDuration(offer.seconds)})
                </button>
              )}
            </div>
            {offer?.kind === "up-to-date" && (
              <p className="hint">
                Analysed games here are up to date with your depth settings. To re-analyse them more deeply, raise the depths in
                Settings.
              </p>
            )}
            {!isActive && status && (
              <p className="hint">Currently analysing {describeScope(status.scope)}. Choosing these games replaces that; analysis already done is kept.</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}

/** What background analysis is doing: a run's progress with time left and Pause/Resume, or where things stand. */
export function ProgressCard({ status, busy, onAct }: { status: AnalysisStatus; busy: boolean; onAct: (path: "pause" | "resume") => void }) {
  const run = status.total > 0 && !status.error;
  // Pause/Resume shows during a run, and whenever analysis is paused (new games wait until it resumes).
  const toggle = !status.error && (run || status.paused);
  const pct = status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;
  return (
    <section className="card progress-card" aria-live="polite">
      <div className="card-head">
        <h2>Analysis</h2>
        {toggle && (
          <button type="button" className="secondary with-icon" disabled={busy} onClick={() => onAct(status.paused ? "resume" : "pause")}>
            {status.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            {status.paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>
      {status.error ? (
        <p className="error">
          Analysis stopped: {status.error}{" "}
          <button type="button" className="secondary" onClick={() => onAct("resume")}>
            Try again
          </button>
        </p>
      ) : run ? (
        <>
          <p className="progress-headline">
            <strong>
              {status.paused ? "Paused" : "Analysing"} · {status.done} of {status.total} games done
            </strong>
            {!status.paused && status.secondsLeft !== null && <span className="hint"> · {formatDuration(status.secondsLeft)} left</span>}
            {status.heldForReview && <span className="hint"> · on hold while you review a game</span>}
          </p>
          <div className="progress progress-large" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Analysis progress">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="hint">Covering {describeScope(status.scope)}.</p>
        </>
      ) : (
        <p className="progress-headline">
          {status.inScope === 0
            ? `No games from ${describeScope(status.scope)} yet.`
            : status.analysedInScope === status.inScope
              ? `All ${status.inScope} games from ${describeScope(status.scope)} are analysed.`
              : `${status.analysedInScope} of ${status.inScope} games from ${describeScope(status.scope)} are analysed.`}
          <span className="hint">
            {status.paused ? " Analysis is paused: new games wait until you resume." : " New games are analysed automatically."}
          </span>
        </p>
      )}
    </section>
  );
}

/** The four kinds of selection as a segmented control, then the choices of the selected kind. */
export function ScopePicker({ draft, onChange }: { draft: ScopeDraft; onChange: (next: ScopeDraft) => void }) {
  const set = (patch: Partial<ScopeDraft>) => onChange({ ...draft, ...patch });
  const choice = (label: string, pressed: boolean, onClick: () => void) => (
    <button key={label} type="button" className={`chip ${pressed ? "selected" : ""}`} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <div className="scope-picker">
      <div className="segmented" role="radiogroup" aria-label="Which games">
        {KINDS.map(({ kind, label }) => (
          <button key={kind} type="button" role="radio" aria-checked={draft.kind === kind} onClick={() => set({ kind })}>
            {label}
          </button>
        ))}
      </div>
      <div className="scope-options">
        {draft.kind === "days" && DAY_CHOICES.map((d) => choice(d === 365 ? "1 year" : `${d} days`, draft.days === d, () => set({ days: d })))}
        {draft.kind === "games" && (
          <>
            {GAME_CHOICES.map((n) => choice(String(n), draft.count === n, () => set({ count: n })))}
            <label className="field-inline">
              <span className="hint">Or a number</span>
              <input
                type="number"
                min={1}
                value={draft.count || ""}
                onChange={(e) => set({ count: Math.max(0, Math.floor(e.target.valueAsNumber || 0)) })}
              />
            </label>
          </>
        )}
        {draft.kind === "range" && (
          <>
            <label className="field-inline">
              <span className="hint">From</span>
              <input type="date" value={toInputValue(draft.from)} onChange={(e) => set({ from: fromInputValue(e.target.value) })} />
            </label>
            <label className="field-inline">
              <span className="hint">To</span>
              <input
                type="date"
                value={toInputValue(draft.to === undefined ? undefined : draft.to - 86_400)}
                onChange={(e) => {
                  const d = fromInputValue(e.target.value);
                  set({ to: d === undefined ? undefined : endOfDayExclusive(d) });
                }}
              />
            </label>
          </>
        )}
        {draft.kind === "all" && <p className="hint">Every imported rapid game.</p>}
      </div>
    </div>
  );
}

/** The screen's one main button, with a spinner while its action runs. */
export function AnalyseButton({ busy, onClick, label }: { busy: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className="with-icon" disabled={busy} onClick={onClick}>
      {busy && <LoaderCircle className="spinner" aria-hidden="true" />}
      {label}
    </button>
  );
}
