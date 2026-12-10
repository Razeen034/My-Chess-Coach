import { useCallback, useEffect, useRef, useState } from "react";
import type { SyncResult } from "../../server/importer.ts";
import type { GamePage, RatingPoint } from "../../server/games.ts";
import type { GameAnalysisStatus } from "../../server/analysis.ts";
import type { GameListSummary } from "../../server/review.ts";
import { useAnalysisStatus } from "./analysisStatus.ts";
import { DateFilter } from "./DateFilter.tsx";
import { RatingChart } from "./RatingChart.tsx";
import { rangeQuery, type Range } from "./dateRange.ts";

type SyncState =
  | { kind: "idle" }
  | { kind: "syncing" }
  | { kind: "done"; result: SyncResult }
  | { kind: "error"; message: string };

const PAGE_SIZE = 20;

/**
 * The Player's Imported Games: a date filter scoping a rating graph and a paged game list.
 * Sync also runs automatically when the app opens.
 */
export function Games({
  username,
  version,
  visible,
  onReview,
}: {
  username: string;
  version: number;
  /** False while another screen shows; the list then waits to refresh until it is visible again. */
  visible: boolean;
  onReview: (url: string) => void;
}) {
  const [page, setPage] = useState<ListedPage | null>(null);
  const [ratings, setRatings] = useState<RatingPoint[]>([]);
  const [preset, setPreset] = useState("all");
  const [range, setRange] = useState<Range>({});
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sync, setSync] = useState<SyncState>({ kind: "idle" });
  const [dataVersion, setDataVersion] = useState(0);
  const [analysisTick, setAnalysisTick] = useState(0);
  const onAnalysisProgress = useCallback(() => setAnalysisTick((t) => t + 1), []);
  // Refresh the list as background analysis finishes games (its status is polled for the sidebar anyway),
  // only while the list is visible, and once on coming back if games finished meanwhile.
  const analysis = useAnalysisStatus();
  const finished = analysis ? `${analysis.analysedInScope}/${analysis.done}` : "";
  const shownFinished = useRef("");
  useEffect(() => {
    if (!visible || !finished) return;
    if (shownFinished.current && shownFinished.current !== finished) onAnalysisProgress();
    shownFinished.current = finished;
  }, [finished, visible, onAnalysisProgress]);
  const autoSynced = useRef(false);

  // Games for the current range and page. Refetching keeps the old list on screen, dimmed.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const q = rangeQuery(range);
    fetch(`/api/games?limit=${PAGE_SIZE}&offset=${offset}${q ? `&${q}` : ""}`)
      .then((r) => r.json())
      .then((body: ListedPage) => !cancelled && setPage(body))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [range, offset, version, dataVersion, analysisTick]);

  // The whole rating history; the graph filters it to the range itself.
  useEffect(() => {
    fetch("/api/ratings")
      .then((r) => r.json())
      .then(setRatings)
      .catch(() => {});
  }, [version, dataVersion]);

  const runSync = useCallback(async () => {
    setSync({ kind: "syncing" });
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const body = await res.json();
      setSync(res.ok ? { kind: "done", result: body } : { kind: "error", message: body.error });
    } catch {
      setSync({ kind: "error", message: "Can't reach the local server." });
    }
    setDataVersion((v) => v + 1);
  }, []);

  // Sync once when the app opens, as soon as a username is known.
  useEffect(() => {
    if (username && !autoSynced.current) {
      autoSynced.current = true;
      runSync();
    }
  }, [username, runSync]);

  const changeRange = (nextPreset: string, next: Range) => {
    setPreset(nextPreset);
    setRange(next);
    setOffset(0);
  };

  const total = page?.total ?? 0;
  const games = page?.games ?? [];

  const analyseOne = async (url: string) => {
    await fetch("/api/analysis/game", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
    onAnalysisProgress();
  };

  return (
    <>
    <section className="card">
      <div className="card-head">
        <h2>Games</h2>
        <button
          type="button"
          className="secondary"
          onClick={runSync}
          disabled={!username || sync.kind === "syncing"}
        >
          {sync.kind === "syncing" ? "Syncing…" : "Sync"}
        </button>
      </div>

      {!username && <p className="hint">Enter your Chess.com username in Settings to import your games.</p>}
      <SyncLine state={sync} />

      {username && (
        <>
          <DateFilter preset={preset} range={range} onChange={changeRange} />
          <RatingChart points={ratings} range={range} onSelectRange={(r) => changeRange("custom", r)} />
        </>
      )}

      {games.length > 0 && (
        <div className={loading ? "refetching" : undefined}>
          <table className="games">
            <thead>
              <tr>
                <th>Date</th>
                <th>Opponent</th>
                <th>Ratings</th>
                <th>Time</th>
                <th>Result</th>
                <th className="num" title="Your accuracy, and Chess.com's when it has one">
                  Accuracy
                </th>
                <th className="num" title="Your Blunders">
                  ?? <span className="hint">Bl.</span>
                </th>
                <th className="num" title="Your Mistakes">
                  ? <span className="hint">Mi.</span>
                </th>
                <th className="num" title="Your Misses">
                  ✗ <span className="hint">Miss</span>
                </th>
                <th>Analysis</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g) => (
                <tr key={g.url}>
                  <td>{new Date(g.endTime * 1000).toLocaleDateString()}</td>
                  <td>
                    <span className={`piece ${g.colour}`} title={`You played ${g.colour}`} />
                    <button type="button" className="link-button opponent" onClick={() => onReview(g.url)} title="Open Game Review">
                      {g.opponent}
                    </button>
                  </td>
                  <td className="num">
                    {g.playerRating} vs {g.opponentRating}
                  </td>
                  <td>
                    {formatTimeControl(g.timeControl)}
                    {!g.rated && <span className="hint"> unrated</span>}
                  </td>
                  <td>
                    <a className={`result ${g.result}`} href={g.url} target="_blank" rel="noreferrer">
                      {g.result}
                    </a>
                  </td>
                  <SummaryCells summary={g.summary} />
                  <td>
                    <AnalysisCell status={g.analysis} onAnalyse={() => analyseOne(g.url)} onReview={() => onReview(g.url)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pager">
            <span className="hint">
              {offset + 1}–{offset + games.length} of {total.toLocaleString()} games
            </span>
            <div className="pager-buttons">
              <button
                type="button"
                className="secondary"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                ← Newer
              </button>
              <button
                type="button"
                className="secondary"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Older →
              </button>
            </div>
          </div>
        </div>
      )}
      {page && games.length === 0 && username && sync.kind !== "syncing" && (
        <p className="hint">{range.from || range.to ? "No rapid games in this date range." : "No rapid games imported yet."}</p>
      )}
    </section>
    </>
  );
}

type ListedPage = Omit<GamePage, "games"> & {
  games: (GamePage["games"][number] & { analysis: GameAnalysisStatus; summary: GameListSummary | null })[];
};

function AnalysisCell({
  status,
  onAnalyse,
  onReview,
}: {
  status: GameAnalysisStatus;
  onAnalyse: () => void;
  onReview: () => void;
}) {
  switch (status) {
    case "done":
      return (
        <button type="button" className="link-button" onClick={onReview}>
          Review
        </button>
      );
    case "analysing":
      return <span className="status analysing">Analysing…</span>;
    case "queued":
      return <span className="status queued">Queued</span>;
    case "failed":
      return <span className="status failed" title="The game record couldn't be read">Couldn't read</span>;
    default:
      return (
        <button type="button" className="link-button" onClick={onAnalyse}>
          Analyse
        </button>
      );
  }
}

function SyncLine({ state }: { state: SyncState }) {
  if (state.kind === "syncing") return <p className="hint">Fetching your games from Chess.com…</p>;
  if (state.kind === "error") return <p className="error">{state.message}</p>;
  if (state.kind !== "done") return null;
  const { imported, failures } = state.result;
  return (
    <p className="hint">
      {imported === 0 ? "Up to date." : `Imported ${imported} new game${imported === 1 ? "" : "s"}.`}
      {failures.length > 0 && (
        <span className="error">
          {" "}
          {failures.length} problem{failures.length === 1 ? "" : "s"}:{" "}
          {failures.map((f) => `${f.month}: ${f.reason}`).join("; ")}
        </span>
      )}
    </p>
  );
}

/** "600" → "10 min", "600+5" → "10 | 5". */
export function formatTimeControl(tc: string): string {
  const [base, inc] = tc.split("+").map(Number);
  if (base === undefined || Number.isNaN(base)) return tc;
  const mins = base % 60 === 0 ? `${base / 60}` : `${(base / 60).toFixed(1)}`;
  return inc ? `${mins} | ${inc}` : `${mins} min`;
}

/** The Player's accuracy and error counts for one game; blank until the game is analysed. */
export function SummaryCells({ summary }: { summary: GameListSummary | null }) {
  if (!summary) {
    return (
      <>
        <td className="num hint">–</td>
        <td className="num hint">–</td>
        <td className="num hint">–</td>
        <td className="num hint">–</td>
      </>
    );
  }
  const count = (n: number, label: string) => (
    <td className={`num count${n === 0 ? " zero" : ""}`} title={`${n} ${label}${n === 1 ? "" : label.endsWith("s") ? "es" : "s"}`}>
      {n}
    </td>
  );
  return (
    <>
      <td className="num accuracy">
        {summary.accuracy ?? "–"}
        {summary.chessComAccuracy !== null && (
          <span className="hint" title="Chess.com's own accuracy">
            {" "}
            ({summary.chessComAccuracy})
          </span>
        )}
      </td>
      {count(summary.blunders, "blunder")}
      {count(summary.mistakes, "mistake")}
      {count(summary.misses, "miss")}
    </>
  );
}
