import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportedGame, SyncResult } from "../../server/importer.ts";

type SyncState =
  | { kind: "idle" }
  | { kind: "syncing" }
  | { kind: "done"; result: SyncResult }
  | { kind: "error"; message: string };

/** The Player's Imported Games, with a Sync that also runs automatically when the app opens. */
export function Games({ username, version }: { username: string; version: number }) {
  const [games, setGames] = useState<ImportedGame[] | null>(null);
  const [sync, setSync] = useState<SyncState>({ kind: "idle" });
  const autoSynced = useRef(false);

  const loadGames = useCallback(async () => {
    const res = await fetch("/api/games");
    setGames(await res.json());
  }, []);

  const runSync = useCallback(async () => {
    setSync({ kind: "syncing" });
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const body = await res.json();
      setSync(res.ok ? { kind: "done", result: body } : { kind: "error", message: body.error });
    } catch {
      setSync({ kind: "error", message: "Can't reach the local server." });
    }
    await loadGames();
  }, [loadGames]);

  // Reload whenever settings were saved (the username may have changed).
  useEffect(() => {
    loadGames().catch(() => {});
  }, [loadGames, version]);

  // Sync once when the app opens, as soon as a username is known.
  useEffect(() => {
    if (username && !autoSynced.current) {
      autoSynced.current = true;
      runSync();
    }
  }, [username, runSync]);

  return (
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

      {games && games.length > 0 && (
        <table className="games">
          <thead>
            <tr>
              <th>Date</th>
              <th>Opponent</th>
              <th>Ratings</th>
              <th>Time</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.url}>
                <td>{new Date(g.endTime * 1000).toLocaleDateString()}</td>
                <td>
                  <span className={`piece ${g.colour}`} title={`You played ${g.colour}`} />
                  {g.opponent}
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
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {games && games.length === 0 && username && sync.kind !== "syncing" && (
        <p className="hint">No rapid games imported yet.</p>
      )}
    </section>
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
