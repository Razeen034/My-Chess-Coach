import { useEffect, useState } from "react";
import { LoaderCircle, Pause, Play, type LucideIcon } from "lucide-react";
import type { AnalysisStatus, Estimate, Scope } from "../../server/analysis.ts";
import { endOfDayExclusive, fromInputValue, toInputValue } from "./dateRange.ts";
import { publishAnalysisStatus, useAnalysisStatus } from "./analysisStatus.ts";
import { analysisSummary, describeScope, formatDuration } from "./analysisText.ts";

export { describeScope, formatDuration };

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

/** Why a selection has no scope yet, in words for the Player; null when it is complete. */
export function incompleteReason(d: ScopeDraft): string | null {
  if (scopeFromDraft(d)) return null;
  return d.kind === "games" ? "Choose how many games." : "The end date is before the start date.";
}

/** The actions the Analysis screen can run; at most one at a time. */
type Action = "pause" | "resume" | "apply" | "reanalyse";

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
  const [busy, setBusy] = useState<Action | null>(null);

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

  const act = async (action: Action, body?: object) => {
    setBusy(action);
    try {
      const res = await fetch(`/api/analysis/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      if (!res.ok) return;
      publishAnalysisStatus((await res.json()) as AnalysisStatus);
      // Applying a selection makes it the scope; pausing or resuming keeps the Player's unapplied choice.
      if (action === "apply" || action === "reanalyse") setDraft(null);
    } finally {
      setBusy(null);
    }
  };

  if (!enabled) return null;
  const offer = reanalyseOffer(estimate, reEstimate);
  const missing = shown ? incompleteReason(shown) : null;
  // Not offered for the selection already being worked through: pressing it again would change nothing.
  const runUnderway = !!status && status.total > 0;
  const offerAnalyse = !!selected && !!estimate && (!isActive || (estimate.toAnalyse > 0 && !runUnderway));

  return (
    <>
      {status ? (
        <ProgressCard status={status} busy={busy} onAct={act} />
      ) : (
        <section className="card progress-card">
          <h2>Analysis</h2>
          <p className="hint">Checking analysis…</p>
        </section>
      )}

      {shown && (
        <section className="card analysis-scope">
          <h2>Which games to analyse</h2>
          <ScopePicker draft={shown} onChange={setDraft} />
          {missing && <p className="hint">{missing}</p>}

          {estimate && selected && (
            <div className="estimate">
              <p className="hint">
                {estimate.games.toLocaleString()} game{estimate.games === 1 ? "" : "s"} in this selection
                {estimate.toAnalyse === 0
                  ? " · all analysed"
                  : ` · ${estimate.toAnalyse.toLocaleString()} to analyse · ~${estimate.positions.toLocaleString()} positions · ${formatDuration(estimate.seconds)} on this Mac`}
              </p>
              {(offerAnalyse || offer?.kind === "offer") && (
              <div className="actions">
                {offerAnalyse && (
                  <WorkButton working={busy === "apply"} disabled={busy !== null} onClick={() => act("apply", { scope: selected })}>
                    {isActive ? "Analyse" : "Analyse these games"}
                  </WorkButton>
                )}
                {offer?.kind === "offer" && (
                  <WorkButton
                    className="secondary"
                    working={busy === "reanalyse"}
                    disabled={busy !== null}
                    title="Redo these games at the current depth settings"
                    onClick={() => {
                      if (confirm(`Analyse ${offer.games} games at the current depths (including ones analysed less deeply before)? This takes ${formatDuration(offer.seconds)}.`)) {
                        act("reanalyse", { scope: selected });
                      }
                    }}
                  >
                    Re-analyse ({formatDuration(offer.seconds)})
                  </WorkButton>
                )}
              </div>
              )}
              {offer?.kind === "up-to-date" && (
                <p className="hint">
                  Analysed games here are up to date with your depth settings. To re-analyse them more deeply, raise the depths in
                  Settings.
                </p>
              )}
              {!isActive && status && (
                <p className="hint">Background analysis covers {describeScope(status.scope)}. Choosing these games replaces that; analysis already done is kept.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/**
 * What background analysis is doing, in the sidebar's own words (analysisText.ts), larger, with a progress
 * bar, what it covers, and Pause/Resume during a run or whenever it is paused (new games wait until it resumes).
 */
export function ProgressCard({ status, busy, onAct }: { status: AnalysisStatus; busy: Action | null; onAct: (action: "pause" | "resume") => void }) {
  const summary = analysisSummary(status);
  const showPauseResume = !status.error && (status.total > 0 || status.paused);
  const pauseOrResume = status.paused ? "resume" : "pause";
  return (
    <section className="card progress-card">
      <div className="card-head">
        <h2>Analysis</h2>
        {showPauseResume && (
          <WorkButton
            className="secondary"
            working={busy === pauseOrResume}
            disabled={busy !== null}
            icon={status.paused ? Play : Pause}
            onClick={() => onAct(pauseOrResume)}
          >
            {status.paused ? "Resume" : "Pause"}
          </WorkButton>
        )}
      </div>
      {status.error ? (
        <p className="error" role="alert">
          Analysis stopped: {status.error}{" "}
          <WorkButton className="secondary" working={busy === "resume"} disabled={busy !== null} onClick={() => onAct("resume")}>
            Try again
          </WorkButton>
        </p>
      ) : (
        <>
          <p className="progress-headline">
            <strong>{summary.text}</strong>
            {status.paused && status.total === 0 && <span className="hint"> Analysis is paused: new games wait until you resume.</span>}
          </p>
          <div
            className="progress progress-large"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(summary.fraction * 100)}
            aria-label="Analysis progress"
          >
            <div className="progress-fill" style={{ width: `${Math.round(summary.fraction * 100)}%` }} />
          </div>
          <p className="hint">
            Covering {describeScope(status.scope)}.{!status.paused && status.total === 0 && " New games are analysed automatically."}
          </p>
        </>
      )}
    </section>
  );
}

const DAY_LABEL: Record<number, string> = { 365: "1 year" };
const dayLabel = (d: number) => DAY_LABEL[d] ?? `${d} days`;

/** The four kinds of selection as a segmented row of toggle buttons, then the choices of the selected kind. */
export function ScopePicker({ draft, onChange }: { draft: ScopeDraft; onChange: (next: ScopeDraft) => void }) {
  const set = (patch: Partial<ScopeDraft>) => onChange({ ...draft, ...patch });
  const chip = (label: string, pressed: boolean, onClick: () => void) => (
    <button key={label} type="button" className={`chip ${pressed ? "selected" : ""}`} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
  // A saved day count that isn't one of the choices stays selectable.
  const days = DAY_CHOICES.includes(draft.days) ? DAY_CHOICES : [...DAY_CHOICES, draft.days].sort((a, b) => a - b);
  return (
    <div className="scope-picker">
      <div className="segmented" role="group" aria-label="Which games">
        {KINDS.map(({ kind, label }) => (
          <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => set({ kind })}>
            {label}
          </button>
        ))}
      </div>
      <div className="scope-options">
        {draft.kind === "days" && days.map((d) => chip(dayLabel(d), draft.days === d, () => set({ days: d })))}
        {draft.kind === "games" && (
          <>
            {GAME_CHOICES.map((n) => chip(String(n), draft.count === n, () => set({ count: n })))}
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

/** A button that runs an action: a spinner replaces its icon while the action runs. */
export function WorkButton({
  working,
  disabled,
  onClick,
  children,
  className,
  icon: Icon,
  title,
}: {
  working: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  icon?: LucideIcon;
  title?: string;
}) {
  return (
    <button type="button" className={className ? `${className} with-icon` : "with-icon"} disabled={disabled} onClick={onClick} title={title}>
      {working ? <LoaderCircle className="spinner" aria-hidden="true" /> : Icon && <Icon aria-hidden="true" />}
      {children}
    </button>
  );
}
