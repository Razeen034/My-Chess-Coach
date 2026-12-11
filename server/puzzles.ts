import type { Db } from "./db.ts";
import type { AnalysisService } from "./analysis.ts";
import type { OpeningBook } from "./openings.ts";
import type { Fact, Reason } from "./reasons.ts";
import type { Label } from "./classify.ts";
import { buildReview } from "./review.ts";
import { positionKey } from "./positions.ts";

/** A kind of error the Player makes again and again; each Puzzle is tagged with one. */
export type Weakness =
  | "allowingMates"
  | "missingMates"
  | "missingForks"
  | "undefendedPieces"
  | "ignoringThreats"
  | "missingFreeMaterial"
  | "notPunishing"
  | "general";

/** Facts that name a specific kind of error, most telling first. */
const SPECIFIC: [Fact["kind"], Weakness][] = [
  ["allowedMate", "allowingMates"],
  ["missedMate", "missingMates"],
  ["missedFork", "missingForks"],
  ["hangingPiece", "undefendedPieces"],
  ["ignoredThreat", "ignoringThreats"],
  ["missedCapture", "missingFreeMaterial"],
];

/**
 * The Weakness an error shows: its most specific fact, then a missed punishment, then General
 * (a worse position or lost material says an error happened, not what kind).
 */
export function weaknessOf(reason: Reason): Weakness {
  const kinds = new Set(reason.facts.map((f) => f.kind));
  for (const [kind, weakness] of SPECIFIC) if (kinds.has(kind)) return weakness;
  if (kinds.has("missedPunishment")) return "notPunishing";
  return "general";
}

const PUZZLE_LABELS: ReadonlySet<Label> = new Set<Label>(["Blunder", "Mistake", "Miss"]);
const WINDOW_SECONDS = 365 * 24 * 60 * 60;

const UNCOLLECTED = `FROM game_analysis a JOIN imported_games g USING (url) LEFT JOIN training_games t USING (url)
  WHERE a.status = 'done' AND t.url IS NULL AND g.end_time >= ?`;
const windowStart = (nowMs: number) => Math.floor(nowMs / 1000) - WINDOW_SECONDS;

/** How many analysed games from the last 12 months haven't been turned into Puzzles yet. */
export function gamesToCollect(db: Db, nowMs: number): number {
  return (db.prepare(`SELECT COUNT(*) AS n ${UNCOLLECTED}`).get(windowStart(nowMs)) as { n: number }).n;
}

/**
 * Turns the Player's Blunders, Mistakes and Misses in analysed games from the last 12 months into Puzzles,
 * reading at most `max` games not collected yet (each takes ~15 ms). Returns how many games are left.
 */
export function collectPuzzles(db: Db, analysis: AnalysisService, book: OpeningBook, nowMs: number, max: number) {
  const games = db
    .prepare(`SELECT a.url, a.done_at ${UNCOLLECTED} LIMIT ?`)
    .all(windowStart(nowMs), max) as { url: string; done_at: number | null }[];

  const findPuzzle = db.prepare("SELECT id FROM puzzles WHERE position = ?");
  const addPuzzle = db.prepare(
    "INSERT INTO puzzles (position, fen, label, weakness, best_move) VALUES (?, ?, ?, ?, ?) RETURNING id",
  );
  const addSource = db.prepare("INSERT OR IGNORE INTO puzzle_sources (puzzle_id, url, ply) VALUES (?, ?, ?)");
  const markCollected = db.prepare("INSERT INTO training_games (url, analysed_at) VALUES (?, ?)");

  for (const { url, done_at } of games) {
    // Just finished games can still be winding down for a moment; they're picked up on the next pass.
    if (analysis.gameStatus(url) !== "done") continue;
    // A game that can't be reviewed is still marked collected, so it isn't retried for ever; re-analysis
    // gives it a new done_at, which is how it will be picked up again.
    const built = buildReview(db, analysis, url, book);
    const moves = built?.ready ? built.review.moves : [];
    db.exec("BEGIN");
    try {
      for (const m of moves) {
        if (!m.byPlayer || !PUZZLE_LABELS.has(m.label) || !m.reason || !m.bestMove) continue;
        const position = positionKey(m.fenBefore);
        const found = findPuzzle.get(position) as { id: number } | undefined;
        const id =
          found?.id ??
          (addPuzzle.get(position, m.fenBefore, m.label, weaknessOf(m.reason), m.bestMove.uci) as { id: number }).id;
        addSource.run(id, url, m.ply);
      }
      markCollected.run(url, done_at ?? 0);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return gamesToCollect(db, nowMs);
}

/**
 * Collects Puzzles in the background, a few games at a time, so a large backfill never holds up the server.
 * `kick()` starts it (again) whenever there may be new games; `idle()` resolves once nothing is left.
 */
export class PuzzleCollector {
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(private collect: (max: number) => number) {}

  kick() {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) this.kick();
    });
  }

  private async run() {
    try {
      // Start on a later tick: the kick may come from inside analysis, or from the server starting up.
      await new Promise((r) => setImmediate(r));
      do {
        this.again = false;
        while (!this.stopped && this.collect(5) > 0) await new Promise((r) => setImmediate(r));
      } while (this.again && !this.stopped);
    } catch (err) {
      // Never take the server down over Puzzles: the next kick (a finished game, opening Training) tries again.
      console.error("Collecting Puzzles failed:", err);
    }
  }

  async idle() {
    while (this.running) await this.running;
  }

  async stop() {
    this.stopped = true;
    await this.idle();
  }
}

export type PuzzleCounts = {
  puzzles: number;
  weaknesses: { weakness: Weakness; puzzles: number }[];
  /** Analysed games still being turned into Puzzles in the background. */
  gamesToCollect: number;
};

/** How many Puzzles there are, in all and per Weakness (most first). */
export function puzzleCounts(db: Db, nowMs: number): PuzzleCounts {
  const weaknesses = db
    .prepare(
      `SELECT weakness, COUNT(*) AS puzzles FROM puzzles WHERE status != 'withdrawn'
       GROUP BY weakness ORDER BY puzzles DESC, weakness`,
    )
    .all() as { weakness: Weakness; puzzles: number }[];
  return {
    puzzles: weaknesses.reduce((n, w) => n + w.puzzles, 0),
    weaknesses,
    gamesToCollect: gamesToCollect(db, nowMs),
  };
}
