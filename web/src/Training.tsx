import { useEffect, useState } from "react";
import type { PuzzleCounts, Weakness } from "../../server/puzzles.ts";

/** Each Weakness in the Player's words (docs/design/training.md). */
const WEAKNESS_NAMES: Record<Weakness, string> = {
  allowingMates: "Allowing mates",
  missingMates: "Missing mates",
  missingForks: "Missing forks",
  undefendedPieces: "Leaving pieces undefended",
  ignoringThreats: "Ignoring threats",
  missingFreeMaterial: "Missing free material",
  notPunishing: "Not punishing errors",
  general: "General",
};

/** The Training home. For now it shows how many Puzzles the Player's analysed games have given. */
export function Training() {
  const [counts, setCounts] = useState<PuzzleCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetch("/api/training")
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((body: PuzzleCounts) => {
          if (cancelled) return;
          setCounts(body);
          // While games are still being gone through, the count grows: check again shortly.
          if (body.gamesToCollect > 0) timer = setTimeout(load, 2000);
        })
        .catch((err: Error) => !cancelled && setError(err.message));
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (error) {
    return (
      <PuzzlesCard>
        <p className="error">Couldn't load your Puzzles: {error}</p>
      </PuzzlesCard>
    );
  }
  if (!counts) {
    return (
      <PuzzlesCard busy>
        <span className="placeholder wide" />
        <span className="placeholder" />
      </PuzzlesCard>
    );
  }
  return <PuzzleCountCard counts={counts} />;
}

function PuzzlesCard({ busy, className = "", children }: { busy?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <section className={`card ${className}`.trim()} aria-busy={busy || undefined}>
      <h2>Puzzles</h2>
      {children}
    </section>
  );
}

/** "1 game", "683 games". */
const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function PuzzleCountCard({ counts }: { counts: PuzzleCounts }) {
  const collecting = counts.gamesToCollect > 0 && (
    <p className="hint">Still going through {count(counts.gamesToCollect, "analysed game", "analysed games")}; more Puzzles to come.</p>
  );
  if (counts.puzzles === 0) {
    return (
      <PuzzlesCard>
        {collecting || (
          <p className="hint">
            No Puzzles yet. Your Blunders, Mistakes and Misses become Puzzles once your games from the last 12 months are
            analysed.
          </p>
        )}
      </PuzzlesCard>
    );
  }
  // General is never a Weakness to focus on, so it goes last whatever its size.
  const rows = [...counts.weaknesses].sort((a, b) => Number(a.weakness === "general") - Number(b.weakness === "general"));
  return (
    <PuzzlesCard className="puzzle-counts">
      <p>{count(counts.puzzles, "Puzzle", "Puzzles")} from your last 12 months of games</p>
      {collecting}
      <table>
        <tbody>
          {rows.map((w) => (
            <tr key={w.weakness}>
              <th scope="row">{WEAKNESS_NAMES[w.weakness]}</th>
              <td>{w.puzzles.toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PuzzlesCard>
  );
}
