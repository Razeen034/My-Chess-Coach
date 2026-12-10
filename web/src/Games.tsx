import { useCallback, useEffect, useRef, useState } from "react";
import type { SyncResult } from "../../server/importer.ts";
import type { GamePage, RatingPoint } from "../../server/games.ts";
import type { GameAnalysisStatus } from "../../server/analysis.ts";
import type { GameListSummary } from "../../server/review.ts";
import { useAnalysisStatus } from "./analysisStatus.ts";
import { DateFilter } from "./DateFilter.tsx";
import { RatingChart } from "./RatingChart.tsx";
import { rangeQuery, type Range } from "./dateRange.ts";
import { LoaderCircle, RefreshCw } from "lucide-react";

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

        {username && (!page || games.length > 0) && (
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
export type ListedGame = GamePage["games"][number] & { analysis: GameAnalysisStatus; summary: GameListSummary | null };
type ListedPage = Omit<GamePage, "games"> & { games: ListedGame[] };

const RESULT = { win: ["W", "Win"], loss: ["L", "Loss"], draw: ["D", "Draw"] } as const;
const NOT_ANALYSED: Record<Exclude<GameAnalysisStatus, "done" | null>, string> = {
  queued: "Queued",
  analysing: "Analysing…",
  failed: "Couldn't read",
};

/**
 * One game in the list. The whole row opens Game Review (the opponent's name is its button for the
 * keyboard); a game not yet analysed is queued for analysis when its review opens.
 */
export function GameRow({ game: g, onReview }: { game: ListedGame; onReview: (url: string) => void }) {
  const [letter, word] = RESULT[g.result];
  const you = (
    <>
      You <span className="rating">({g.playerRating})</span>
    </>
  );
  const them = (
    <>
      <button type="button" className="link-button opponent" title="Open Game Review">
        {g.opponent}
      </button>{" "}
      <span className="rating">({g.opponentRating})</span>
    </>
  );
  const [white, black] = g.colour === "white" ? [you, them] : [them, you];
  const s = g.summary;
  return (
    <tr className="game-row" onClick={() => onReview(g.url)}>
      <td className="col-result">
        <span className={`result-square ${g.result}`} title={word}>
          {letter}
        </span>
      </td>
      <td>
        <div className="players">
          <span className="player">
            <span className="piece white" aria-label="White" />
            {white}
          </span>
          <span className="player">
            <span className="piece black" aria-label="Black" />
            {black}
          </span>
        </div>
      </td>
      <td className="col-opening">{s?.opening ?? <span className="hint">–</span>}</td>
      {s ? (
        <>
          <td className="num accuracy">
            <strong>{s.accuracy ?? "–"}</strong>
            {s.chessComAccuracy !== null && (
              <span className="chesscom" title="Chess.com's own accuracy">
                Chess.com {s.chessComAccuracy}
              </span>
            )}
          </td>
          <td className="errors">
            <ErrorPills blunders={s.blunders} mistakes={s.mistakes} misses={s.misses} />
          </td>
        </>
      ) : (
        <td colSpan={2} className={`analysis-state ${g.analysis ?? "none"}`}>
          {g.analysis && g.analysis !== "done" ? NOT_ANALYSED[g.analysis] : "Not analysed"}
        </td>
      )}
      <td className="num date">
        {new Date(g.endTime * 1000).toLocaleDateString()}
        <span className="hint">
          {formatTimeControl(g.timeControl)}
          {!g.rated && " · unrated"}
        </span>
      </td>
    </tr>
  );
}

const ERRORS = [
  ["blunder", "??", "Blunder"],
  ["mistake", "?", "Mistake"],
  ["miss", "✗", "Miss"],
] as const;

/** The Player's Blunders, Mistakes and Misses in one game, as symbol pills; those at zero are left out. */
function ErrorPills(counts: { blunders: number; mistakes: number; misses: number }) {
  const n = { blunder: counts.blunders, mistake: counts.mistakes, miss: counts.misses };
  const shown = ERRORS.filter(([key]) => n[key] > 0);
  if (!shown.length) return <span className="hint">No errors</span>;
  return (
    <>
      {shown.map(([key, symbol, name]) => (
        <span key={key} className={`pill ${key}`} title={`${n[key]} ${name}${n[key] === 1 ? "" : name.endsWith("s") ? "es" : "s"}`}>
          {symbol} {n[key]}
        </span>
      ))}
    </>
  );
}

/** Grey rows standing in for the first page while it loads. */
export function GameRowPlaceholders({ rows }: { rows: number }) {
  return (
    <>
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
