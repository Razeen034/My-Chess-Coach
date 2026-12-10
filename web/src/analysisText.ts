import type { AnalysisStatus, Scope } from "../../server/analysis.ts";

/** Words for background analysis, shared by the sidebar and the Analysis screen so they always agree. */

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

/** What background analysis is doing, in a few words, and how far along it is (0–1). */
export function analysisSummary(s: AnalysisStatus | null): { text: string; fraction: number } {
  if (!s) return { text: "Checking analysis…", fraction: 0 };
  const scoped = s.inScope ? s.analysedInScope / s.inScope : 1;
  if (s.error) return { text: "Analysis stopped", fraction: scoped };
  if (s.paused) return { text: `Paused · ${s.analysedInScope}/${s.inScope} analysed`, fraction: scoped };
  if (s.running && s.total > 0) {
    const fraction = s.done / s.total;
    if (s.heldForReview) return { text: "On hold while you review", fraction };
    const left = s.secondsLeft === null ? "" : ` · ${formatDuration(s.secondsLeft)} left`;
    return { text: `Analysing ${s.done}/${s.total}${left}`, fraction };
  }
  if (s.inScope === 0) return { text: "No games to analyse", fraction: 1 };
  if (s.analysedInScope === s.inScope) return { text: `All ${s.inScope} games analysed`, fraction: 1 };
  return { text: `${s.analysedInScope}/${s.inScope} games analysed`, fraction: scoped };
}
