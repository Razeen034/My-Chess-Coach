import { useEffect, useState } from "react";
import type { AnalysisStatus, Estimate, Scope } from "../../server/analysis.ts";
import { endOfDayExclusive, fromInputValue, toInputValue } from "./dateRange.ts";
import { publishAnalysisStatus, useAnalysisStatus } from "./analysisStatus.ts";

type Choice =
  | { id: string; label: string; scope: Scope }
  | { id: "custom-games"; label: string }
  | { id: "custom-range"; label: string };

const CHOICES: Choice[] = [
  { id: "d30", label: "Last 30 days", scope: { kind: "days", days: 30 } },
  { id: "d60", label: "Last 60 days", scope: { kind: "days", days: 60 } },
  { id: "d90", label: "Last 90 days", scope: { kind: "days", days: 90 } },
  { id: "d365", label: "Last year", scope: { kind: "days", days: 365 } },
  { id: "g50", label: "Last 50 games", scope: { kind: "games", count: 50 } },
  { id: "g100", label: "Last 100 games", scope: { kind: "games", count: 100 } },
  { id: "g200", label: "Last 200 games", scope: { kind: "games", count: 200 } },
  { id: "g500", label: "Last 500 games", scope: { kind: "games", count: 500 } },
  { id: "custom-games", label: "Last … games (choose a number)" },
  { id: "custom-range", label: "Between two dates" },
  { id: "all", label: "All games", scope: { kind: "all" } },
];

/** The choice matching a saved scope, or the matching custom choice. */
function choiceFor(scope: Scope): string {
  const preset = CHOICES.find((c) => "scope" in c && JSON.stringify(c.scope) === JSON.stringify(scope));
  if (preset) return preset.id;
  return scope.kind === "games" ? "custom-games" : scope.kind === "range" ? "custom-range" : "d60";
}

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

/**
 * Background analysis: choose which games to analyse (by count, by date or all), see the cost first,
 * then watch progress with time left. The status is the page's shared one (analysisStatus.ts); an action's
 * reply is passed on to everyone at once.
 */
export function Analysis({ enabled }: { enabled: boolean }) {
  const status = useAnalysisStatus();
  const [choice, setChoice] = useState<string | null>(null);
  const [customCount, setCustomCount] = useState(300);
  const [customFrom, setCustomFrom] = useState<number | undefined>();
  const [customTo, setCustomTo] = useState<number | undefined>();
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [reEstimate, setReEstimate] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedId = choice ?? (status ? choiceFor(status.scope) : "d60");
  const selected: Scope | null = (() => {
    const c = CHOICES.find((x) => x.id === selectedId)!;
    if ("scope" in c) return c.scope;
    if (c.id === "custom-games") return customCount > 0 ? { kind: "games", count: customCount } : null;
    if (customFrom !== undefined && customTo !== undefined && customFrom >= customTo) return null;
    return { kind: "range", from: customFrom, to: customTo };
  })();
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
      setChoice(null);
    } finally {
      setBusy(false);
    }
  };

  if (!enabled) return null;
  const offer = reanalyseOffer(estimate, reEstimate);

  const running = !!status && status.total > 0 && !status.paused && !status.error;
  const pct = status && status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;

  return (
    <section className="card analysis">
      <div className="card-head">
        <h2>Analysis</h2>
        {status && status.total > 0 && !status.error && (
          <button type="button" className="secondary" disabled={busy} onClick={() => act(status.paused ? "resume" : "pause")}>
            {status.paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>

      {status && (
        <div className="analysis-status" aria-live="polite">
          {status.error ? (
            <p className="error">
              Analysis stopped: {status.error}{" "}
              <button type="button" className="secondary" onClick={() => act("resume")}>
                Try again
              </button>
            </p>
          ) : status.total > 0 ? (
            <>
              <p>
                <strong>
                  {status.paused ? "Paused at" : "Analysing"} {Math.min(status.done + (status.paused ? 0 : 1), status.total)} of{" "}
                  {status.total} games
                </strong>
                {running && status.secondsLeft !== null && <span className="hint"> · {formatDuration(status.secondsLeft)} left</span>}
              </p>
              <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className="progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </>
          ) : (
            <p className="hint">
              {status.analysedInScope} of {status.inScope} games from {describeScope(status.scope)} analysed.
              {status.inScope > 0 && status.analysedInScope === status.inScope && " All done."}
            </p>
          )}
        </div>
      )}

      <div className="scope-row">
        <label className="field-inline">
          <span className="label">Analyse</span>
          <select value={selectedId} onChange={(e) => setChoice(e.target.value)}>
            {CHOICES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {selectedId === "custom-games" && (
          <label className="field-inline">
            <span className="hint">Number of games</span>
            <input
              type="number"
              min={1}
              value={customCount}
              onChange={(e) => {
                setChoice("custom-games");
                setCustomCount(Math.max(0, Math.floor(e.target.valueAsNumber || 0)));
              }}
            />
          </label>
        )}
        {selectedId === "custom-range" && (
          <>
            <label className="field-inline">
              <span className="hint">From</span>
              <input type="date" value={toInputValue(customFrom)} onChange={(e) => setCustomFrom(fromInputValue(e.target.value))} />
            </label>
            <label className="field-inline">
              <span className="hint">To</span>
              <input
                type="date"
                value={toInputValue(customTo === undefined ? undefined : customTo - 86_400)}
                onChange={(e) => {
                  const d = fromInputValue(e.target.value);
                  setCustomTo(d === undefined ? undefined : endOfDayExclusive(d));
                }}
              />
            </label>
          </>
        )}
      </div>

      {estimate && (
        <div className="estimate">
          <p className="hint">
            {estimate.games.toLocaleString()} game{estimate.games === 1 ? "" : "s"} in this selection
            {estimate.toAnalyse === 0
              ? " · all analysed"
              : ` · ${estimate.toAnalyse.toLocaleString()} to analyse · ~${estimate.positions.toLocaleString()} positions · ${formatDuration(estimate.seconds)} on this Mac`}
          </p>
          <div className="actions">
            {(!isActive || estimate.toAnalyse > 0) && selected && (
              <button type="button" disabled={busy} onClick={() => act("apply", { scope: selected })}>
                {isActive ? "Analyse" : "Analyse these games"}
              </button>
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
            <p className="hint">
              Currently analysing {describeScope(status.scope)}. New games in your selection are analysed automatically.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
