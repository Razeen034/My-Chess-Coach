import { useCallback, useEffect, useRef, useState } from "react";
import type { SyncResult } from "../../server/importer.ts";
import type { GamePage, RatingPoint } from "../../server/games.ts";
import type { GameAnalysisStatus } from "../../server/analysis.ts";
import type { GameListSummary } from "../../server/review.ts";
import { useAnalysisStatus } from "./analysisStatus.ts";
import { DateFilter } from "./DateFilter.tsx";
import { RatingChart } from "./RatingChart.tsx";
import { rangeQuery, type Range } from "./dateRange.ts";
import { ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import { routeHash } from "./route.ts";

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
  const [loadError, setLoadError] = useState(false);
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
      .then((body: ListedPage) => {
        if (cancelled) return;
        setPage(body);
        setLoadError(false);
      })
      .catch(() => !cancelled && setLoadError(true))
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

  return (
    <>
      <section className="card chart-card">
        <div className="card-head chart-card-head">
          <h2>Rapid rating</h2>
          {username && <DateFilter preset={preset} range={range} onChange={changeRange} />}
        </div>
        {username ? (
          <RatingChart points={ratings} range={range} onSelectRange={(r) => changeRange("custom", r)} />
        ) : (
          <p className="hint">Enter your Chess.com username in Settings to import your games.</p>
        )}
      </section>

      <section className="card games-card">
        <div className="card-head">
          <h2>Games</h2>
          <button type="button" className="secondary with-icon" onClick={runSync} disabled={!username || sync.kind === "syncing"}>
            {sync.kind === "syncing" ? <LoaderCircle className="spinner" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {sync.kind === "syncing" ? "Syncing…" : "Sync"}
          </button>
        </div>
        <SyncLine state={sync} />
        {loadError && <p className="error">Couldn't load your games. Is the local server running?</p>}

        {username && (page ? games.length > 0 : !loadError) && (
          <div className={loading && page ? "refetching" : undefined}>
            <table className="games">
              <thead>
                <tr>
                  <th className="col-result">
                    <span className="visually-hidden">Result</span>
                  </th>
                  <th>Players</th>
                  <th className="col-opening">Opening</th>
                  <th className="num" title="Your accuracy, and Chess.com's when it has one">
                    Accuracy
                  </th>
                  <th title="Your Blunders, Mistakes and Misses">Your errors</th>
                  <th className="num">Date</th>
                </tr>
              </thead>
              <tbody>
                {page ? games.map((g) => <GameRow key={g.url} game={g} onReview={onReview} />) : <GameRowPlaceholders rows={8} />}
              </tbody>
            </table>
            {page && (
              <div className="pager">
                <span className="hint">
                  {offset + 1}–{offset + games.length} of {total.toLocaleString()} games
                </span>
                <div className="pager-buttons">
                  <button type="button" className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                    ← Newer
                  </button>
                  <button type="button" className="secondary" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>
                    Older →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {page && games.length === 0 && username && sync.kind !== "syncing" && (
          <p className="hint">{range.from || range.to ? "No rapid games in this date range." : "No rapid games imported yet."}</p>
        )}
      </section>
    </>
  );
}

/** One row of the games list, as the list API returns it. */
export type ListedGame = GamePage["games"][number] & {
  /** The opening the game played, from its moves; null if it never was in the book. */
  opening: string | null;
  /** The Player's accuracy as Chess.com shows it, when Chess.com has one. */
  chessComAccuracy: number | null;
  analysis: GameAnalysisStatus;
  summary: GameListSummary | null;
};
type ListedPage = Omit<GamePage, "games"> & { games: ListedGame[] };

const RESULT_LETTER = { win: "W", loss: "L", draw: "D" } as const;
const RESULT_WORD = { win: "Win", loss: "Loss", draw: "Draw" } as const;
/** What a game's row says in place of its error pills until our analysis of it is done. */
const ANALYSIS_STATE: Record<Exclude<NonNullable<GameAnalysisStatus>, "done"> | "none", string> = {
  none: "Not analysed",
  queued: "Queued",
  analysing: "Analysing…",
  failed: "Couldn't read",
};

/**
 * One game in the list. The whole row opens Game Review: the opponent's name is its link (for the
 * keyboard, and to open in a new tab); a game not yet analysed is queued for analysis when its review opens.
 */
export function GameRow({ game: g, onReview }: { game: ListedGame; onReview: (url: string) => void }) {
  const open = () => onReview(g.url);
  const you = (
    <>
      You <span className="rating">({g.playerRating})</span>
    </>
  );
  const opponent = (
    <>
      <a
        href={routeHash({ screen: "review", url: g.url, ply: 0 })}
        className="opponent"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // a new tab or window
          e.preventDefault();
          open();
        }}
      >
        {g.opponent}
      </a>{" "}
      <span className="rating">({g.opponentRating})</span>
    </>
  );
  const [white, black] = g.colour === "white" ? [you, opponent] : [opponent, you];
  const summary = g.summary;
  const state = g.analysis === "done" ? null : (g.analysis ?? "none");
  return (
    <tr
      className="game-row"
      onClick={(e) => {
        // Links handle their own clicks, and selecting text in a row shouldn't open it.
        if ((e.target as Element).closest("a") || window.getSelection()?.toString()) return;
        open();
      }}
    >
      <td className="col-result">
        <span className={`result-square ${g.result}`} title={RESULT_WORD[g.result]}>
          {RESULT_LETTER[g.result]}
          <span className="visually-hidden"> ({RESULT_WORD[g.result]})</span>
        </span>
      </td>
      <td>
        <div className="players">
          <span className="player">
            <span className="piece white" aria-hidden="true" />
            <span className="visually-hidden">White: </span>
            {white}
          </span>
          <span className="player">
            <span className="piece black" aria-hidden="true" />
            <span className="visually-hidden">Black: </span>
            {black}
          </span>
        </div>
      </td>
      <td className="col-opening">{g.opening ?? <span className="hint">–</span>}</td>
      <td className="num accuracy">
        <strong>{summary?.accuracy ?? "–"}</strong>
        {g.chessComAccuracy !== null && (
          <span className="chesscom" title="Chess.com's own accuracy">
            Chess.com {g.chessComAccuracy}
          </span>
        )}
      </td>
      <td className={state ? `analysis-state ${state}` : "errors"}>
        {summary && !state ? <ErrorPills summary={summary} /> : ANALYSIS_STATE[state ?? "none"]}
      </td>
      <td className="num date">
        {new Date(g.endTime * 1000).toLocaleDateString()}
        <span className="hint">
          {formatTimeControl(g.timeControl)}
          {!g.rated && " · unrated"}
          <a href={g.url} target="_blank" rel="noreferrer" className="chesscom-link" title="Open on Chess.com" aria-label="Open on Chess.com">
            <ExternalLink aria-hidden="true" />
          </a>
        </span>
      </td>
    </tr>
  );
}

/** The Player's error kinds shown as pills, with their symbols, by summary field. */
const ERRORS = [
  { field: "blunders", label: "blunder", symbol: "??", name: "Blunder" },
  { field: "mistakes", label: "mistake", symbol: "?", name: "Mistake" },
  { field: "misses", label: "miss", symbol: "✗", name: "Miss" },
] as const;

/** "1 Blunder", "2 Blunders", "3 Misses". */
const countOf = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : name.endsWith("s") ? "es" : "s"}`;

/** The Player's Blunders, Mistakes and Misses in one game, as symbol pills; those at zero are left out. */
function ErrorPills({ summary }: { summary: GameListSummary }) {
  const shown = ERRORS.filter(({ field }) => summary[field] > 0);
  if (!shown.length) return <span className="hint">No errors</span>;
  return (
    <>
      {shown.map(({ field, label, symbol, name }) => (
        <span key={field} className={`pill ${label}`} title={countOf(summary[field], name)}>
          <span aria-hidden="true">
            {symbol} {summary[field]}
          </span>
          <span className="visually-hidden">{countOf(summary[field], name)}</span>
        </span>
      ))}
    </>
  );
}

/** Grey rows standing in for the first page while it loads, announced once to screen readers. */
export function GameRowPlaceholders({ rows }: { rows: number }) {
  return (
    <>
      <tr className="status-row">
        <td colSpan={6}>
          <span className="visually-hidden" role="status">
            Loading games…
          </span>
        </td>
      </tr>
      {Array.from({ length: rows }, (_, i) => (
        <tr key={i} className="placeholder-row" aria-hidden="true">
          <td className="col-result">
            <span className="placeholder square" />
          </td>
          <td>
            <span className="placeholder wide" />
            <span className="placeholder" />
          </td>
          <td className="col-opening">
            <span className="placeholder wide" />
          </td>
          <td>
            <span className="placeholder short" />
          </td>
          <td>
            <span className="placeholder short" />
          </td>
          <td>
            <span className="placeholder short" />
          </td>
        </tr>
      ))}
    </>
  );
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
