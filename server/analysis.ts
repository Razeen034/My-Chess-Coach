import type { Db } from "./db.ts";
import { EnginePool, type Engine, type Evaluation, type Score } from "./engine.ts";
import { countPlies, gamePositions, winChance, type GamePosition } from "./positions.ts";

/** Which Imported Games the Player wants analysed. */
export type Scope =
  | { kind: "days"; days: number }
  | { kind: "games"; count: number }
  | { kind: "range"; from?: number; to?: number }
  | { kind: "all" };

export const DEFAULT_SCOPE: Scope = { kind: "days", days: 60 };

export type AnalysisConfig = {
  /** Pass 1: every position. */
  pass1Depth: number;
  /** Pass 2: suspicious moves only, with the two best moves. */
  pass2Depth: number;
  workers: number;
  stockfishPath: string;
};

export type Estimate = {
  /** Imported Games in the scope. */
  games: number;
  /** Of those, games that still need analysing. */
  toAnalyse: number;
  positions: number;
  seconds: number;
};

export type AnalysisStatus = {
  scope: Scope;
  /** Imported Games in the active scope, and how many of them are analysed. */
  inScope: number;
  analysedInScope: number;
  paused: boolean;
  /** Paused for a moment because the Player is in Game Review. */
  heldForReview: boolean;
  running: boolean;
  /** Games in the current run: analysed so far, and the total including those still queued. */
  done: number;
  total: number;
  current: string | null;
  secondsLeft: number | null;
  error: string | null;
};

export type GameAnalysisStatus = "done" | "queued" | "analysing" | "failed" | null;

/** A move whose pass-1 evaluation loses at least this many Expected Points gets a pass-2 deep check. */
export const SUSPICIOUS_LOSS = 0.03;
/**
 * Starting guess for wall time per game position, before this Mac's pace has been measured
 * (8 engines, depth 16/20, on 600–1000 rated games where about half the moves get a deep check).
 */
const DEFAULT_SECONDS_PER_POSITION = 0.25;

class Paused extends Error {}

type Deps = {
  db: Db;
  /** Starts one engine process for the given configuration. */
  engines: (config: AnalysisConfig) => Engine;
  /** The Player's Chess.com username, lowercase; empty when not set. */
  player: () => Promise<string>;
  config: () => Promise<AnalysisConfig>;
  now: () => number;
  /** Told each time a game's analysis finishes. */
  onGameDone?: (url: string) => void;
};

/**
 * Analyses Imported Games in the background: pass 1 at a fixed depth on every position, then a deeper
 * two-line pass on suspicious moves. Positions are cached across games; per-game status is persisted.
 */
export class AnalysisService {
  private pool: EnginePool | null = null;
  private poolKey = "";
  private running: Promise<void> | null = null;
  private stopped = false;
  /** Games being analysed right now, and each one's progress in positions. */
  private current = new Set<string>();
  private progress = new Map<string, { done: number; total: number }>();
  /** Searches in flight, so games analysed side by side never search the same position twice. */
  private inflight = new Map<string, Promise<Evaluation>>();
  private holdUntil = 0;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private batchDone = 0;
  private error: string | null = null;

  constructor(private deps: Deps) {}

  // ---- state ----

  scope(): Scope {
    const row = this.deps.db.prepare("SELECT value FROM app_state WHERE key = 'analysis_scope'").get() as
      | { value: string }
      | undefined;
    return row ? (JSON.parse(row.value) as Scope) : DEFAULT_SCOPE;
  }

  private setScope(scope: Scope) {
    this.setState("analysis_scope", JSON.stringify(scope));
  }

  paused(): boolean {
    const row = this.deps.db.prepare("SELECT value FROM app_state WHERE key = 'analysis_paused'").get() as
      | { value: string }
      | undefined;
    return row?.value === "1";
  }

  private setState(key: string, value: string) {
    this.deps.db
      .prepare("INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }

  // ---- scope ----

  /** Imported Games in a scope, newest first. */
  gamesInScope(player: string, scope: Scope): string[] {
    const db = this.deps.db;
    const nowSec = Math.floor(this.deps.now() / 1000);
    const rows = (sql: string, ...params: (string | number)[]) =>
      (db.prepare(sql).all(player, ...params) as { url: string }[]).map((r) => r.url);
    const base = "SELECT url FROM imported_games WHERE player = ?";
    switch (scope.kind) {
      case "all":
        return rows(`${base} ORDER BY end_time DESC`);
      case "games":
        return rows(`${base} ORDER BY end_time DESC LIMIT ?`, scope.count);
      case "days":
        return rows(`${base} AND end_time >= ? ORDER BY end_time DESC`, nowSec - scope.days * 86_400);
      case "range":
        return rows(
          `${base} AND end_time >= ? AND end_time < ? ORDER BY end_time DESC`,
          scope.from ?? 0,
          scope.to ?? Number.MAX_SAFE_INTEGER,
        );
    }
  }

  /**
   * What analysing a scope would cost. With `reanalyse`, games already analysed count too, unless they
   * were analysed at the current depths or deeper: every position of theirs is stored at those depths,
   * so re-analysing them takes the engine no time.
   */
  async estimate(scope: Scope, { reanalyse = false } = {}): Promise<Estimate> {
    const player = await this.deps.player();
    const config = await this.deps.config();
    const urls = player ? this.gamesInScope(player, scope) : [];
    const pending = urls.filter((u) => (reanalyse ? !this.analysedAtLeast(u, config) : this.gameStatus(u) !== "done"));
    const positions = pending.reduce((sum, u) => sum + this.plies(u) + 1, 0);
    return {
      games: urls.length,
      toAnalyse: pending.length,
      positions,
      seconds: Math.round(positions * this.secondsPerPosition(config)),
    };
  }

  /** Whether a game is analysed at the given depths or deeper. */
  private analysedAtLeast(url: string, config: AnalysisConfig): boolean {
    const row = this.deps.db
      .prepare("SELECT status, pass1_depth, pass2_depth FROM game_analysis WHERE url = ?")
      .get(url) as { status: string; pass1_depth: number | null; pass2_depth: number | null } | undefined;
    return (
      row?.status === "done" &&
      (row.pass1_depth ?? 0) >= config.pass1Depth &&
      (row.pass2_depth ?? 0) >= config.pass2Depth
    );
  }

  /** Makes `scope` the active scope and starts analysing it. Games outside it leave the queue; analysis is kept. */
  async apply(scope: Scope): Promise<void> {
    this.setScope(scope);
    const player = await this.deps.player();
    if (!player) return;
    const inScope = this.gamesInScope(player, scope);
    const db = this.deps.db;
    db.exec("BEGIN");
    try {
      // Queued games leave the queue: ones analysed before go back to done, the rest are forgotten.
      db.prepare("UPDATE game_analysis SET status = 'done' WHERE status = 'queued' AND priority = 0 AND pass1_depth IS NOT NULL").run();
      db.prepare("DELETE FROM game_analysis WHERE status = 'queued' AND priority = 0").run();
      const queue = db.prepare(
        `INSERT INTO game_analysis (url, status) VALUES (?, 'queued') ON CONFLICT (url) DO NOTHING`,
      );
      for (const url of inScope) queue.run(url);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    this.error = null;
    this.kick();
  }

  /** Queues the games in `scope` not yet analysed at the current depths, to be (re)done at those depths. */
  async reanalyse(scope: Scope): Promise<void> {
    const player = await this.deps.player();
    if (!player) return;
    const stmt = this.deps.db.prepare(
      `INSERT INTO game_analysis (url, status) VALUES (?, 'queued')
       ON CONFLICT (url) DO UPDATE SET status = 'queued'`,
    );
    // Games already analysed at the current depths would finish at once and change nothing: leave them be.
    const config = await this.deps.config();
    for (const url of this.gamesInScope(player, scope)) if (!this.analysedAtLeast(url, config)) stmt.run(url);
    this.error = null;
    this.kick();
  }

  /** Analyses one game ahead of the queue (e.g. an older game opened in Game Review). */
  analyseGame(url: string): boolean {
    const exists = this.deps.db.prepare("SELECT 1 FROM imported_games WHERE url = ?").get(url);
    if (!exists) return false;
    this.deps.db
      .prepare(
        `INSERT INTO game_analysis (url, status, priority) VALUES (?, 'queued', 1)
         ON CONFLICT (url) DO UPDATE SET status = CASE WHEN status = 'done' THEN 'done' ELSE 'queued' END, priority = 1`,
      )
      .run(url);
    this.error = null;
    this.kick();
    return true;
  }

  /** After a sync: queue new games that fall inside the active scope. */
  async onGamesImported(): Promise<void> {
    const player = await this.deps.player();
    if (!player) return;
    const stmt = this.deps.db.prepare(
      "INSERT INTO game_analysis (url, status) VALUES (?, 'queued') ON CONFLICT (url) DO NOTHING",
    );
    for (const url of this.gamesInScope(player, this.scope())) stmt.run(url);
    this.kick();
  }

  pause() {
    this.setState("analysis_paused", "1");
  }

  resume() {
    this.setState("analysis_paused", "0");
    this.error = null;
    this.kick();
  }

  gameStatus(url: string): GameAnalysisStatus {
    if (this.current.has(url)) return "analysing";
    const row = this.deps.db.prepare("SELECT status FROM game_analysis WHERE url = ?").get(url) as
      | { status: "done" | "queued" | "failed" }
      | undefined;
    return row?.status ?? null;
  }

  async status(): Promise<AnalysisStatus> {
    const config = await this.deps.config();
    const queued = this.queuedGames();
    const busy = queued.length > 0 && !this.paused() && !this.held() && !this.error;
    // Remaining work: queued games not started, plus the unfinished share of games in progress.
    const notStarted = queued.filter((u) => !this.current.has(u)).reduce((s, u) => s + this.plies(u) + 1, 0);
    const inProgress = [...this.progress.values()].reduce((s, p) => s + Math.max(0, p.total - p.done), 0);
    const player = await this.deps.player();
    const scopeUrls = player ? this.gamesInScope(player, this.scope()) : [];
    const doneStmt = this.deps.db.prepare("SELECT 1 FROM game_analysis WHERE url = ? AND status = 'done'");
    return {
      scope: this.scope(),
      inScope: scopeUrls.length,
      analysedInScope: scopeUrls.filter((u) => doneStmt.get(u)).length,
      paused: this.paused(),
      heldForReview: this.held(),
      running: this.running !== null,
      done: this.batchDone,
      total: this.batchDone + queued.length,
      current: [...this.current][0] ?? null,
      secondsLeft: busy ? Math.round((notStarted + inProgress) * this.secondsPerPosition(config)) : null,
      error: this.error,
    };
  }

  /** Resolves once nothing is running (for shutdown and tests). */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.holdTimer);
    await this.idle();
    this.pool?.close();
    this.pool = null;
  }

  /** Called at startup: the default scope is analysed automatically, and an interrupted run resumes. */
  async start() {
    const hasScope = this.deps.db.prepare("SELECT 1 FROM app_state WHERE key = 'analysis_scope'").get();
    if (!hasScope) await this.apply(DEFAULT_SCOPE);
    else this.kick();
  }

  // ---- the runner ----

  private queuedGames(): string[] {
    return (
      this.deps.db
        .prepare(
          `SELECT a.url FROM game_analysis a JOIN imported_games g ON g.url = a.url
           WHERE a.status = 'queued' ORDER BY a.priority DESC, g.end_time DESC`,
        )
        .all() as { url: string }[]
    ).map((r) => r.url);
  }

  private kick() {
    if (this.running || this.stopped || this.paused() || this.held() || this.error) return;
    this.running = this.loop().finally(() => {
      this.running = null;
      this.current.clear();
      this.progress.clear();
      if (this.queuedGames().length === 0) this.batchDone = 0;
    });
  }

  /**
   * Analyses several games at once, all feeding one engine pool, so engines never sit idle waiting for
   * one game's slowest search. Stops on pause, stop, or an engine error.
   */
  private async loop() {
    const config = await this.deps.config();
    const lanes = Math.max(2, Math.ceil(config.workers / 2));
    const runStart = performance.now();
    let positionsSearched = 0;

    const lane = async () => {
      while (!this.stopped && !this.paused() && !this.held() && !this.error) {
        const next = this.queuedGames().find((u) => !this.current.has(u));
        if (!next) return;
        this.current.add(next);
        try {
          const searched = await this.analyseOne(next, config);
          this.batchDone++;
          positionsSearched += searched;
          // Measured pace on this Mac, including every overhead; it drives all time estimates.
          // Only positions the engine searched count: ones answered from the cache take no time, and a run
          // made of them would teach a pace of almost nothing.
          if (positionsSearched >= 30) this.recordPace((performance.now() - runStart) / 1000 / positionsSearched, config);
        } catch (err) {
          if (err instanceof Paused) return;
          if (err instanceof BadGame) {
            this.deps.db.prepare("UPDATE game_analysis SET status = 'failed' WHERE url = ?").run(next);
            this.batchDone++;
            continue;
          }
          // Engine trouble (e.g. Stockfish missing): stop until the Player resumes or changes settings.
          this.error ??= (err as Error).message;
          return;
        } finally {
          this.current.delete(next);
          this.progress.delete(next);
        }
      }
    };
    await Promise.all(Array.from({ length: lanes }, lane));
    if (this.error) {
      this.pool?.close();
      this.pool = null;
    }
  }

  private poolFor(config: AnalysisConfig): EnginePool {
    const key = `${config.stockfishPath}|${config.workers}`;
    if (!this.pool || this.poolKey !== key) {
      this.pool?.close();
      this.pool = new EnginePool(() => this.deps.engines(config), config.workers);
      this.poolKey = key;
    }
    return this.pool;
  }

  /** Analyses one game; returns how many of its positions the engine had to search in pass 1 (not cached). */
  private async analyseOne(url: string, config: AnalysisConfig): Promise<number> {
    const row = this.deps.db.prepare("SELECT pgn FROM imported_games WHERE url = ?").get(url) as { pgn: string };
    let positions: GamePosition[];
    try {
      positions = gamePositions(row.pgn);
    } catch (err) {
      throw new BadGame((err as Error).message);
    }
    const pool = this.poolFor(config);
    const progress = { done: 0, total: positions.length };
    this.progress.set(url, progress);

    // Pass 1: every distinct non-terminal position.
    const evals = new Map<string, Evaluation>();
    const todo1 = unique(positions.filter((p) => !p.terminal)).filter((p) => {
      const cached = this.cached(p.key, 1, config.pass1Depth);
      if (cached) evals.set(p.key, cached);
      return !cached;
    });
    progress.done = positions.length - todo1.length;
    await this.runAll(todo1, config.workers, async (p) => {
      evals.set(p.key, await this.evaluate(pool, p, config.pass1Depth, 1));
      progress.done++;
    });

    // Pass 2, around suspicious moves only: the position before the move gets the two best moves (is the
    // Best Move really best, and by how much?); the position after it gets one deep line (what the move
    // really cost). The after-position is also the before-position of the reply, so a Miss is covered.
    const before = new Set<number>();
    const after = new Set<number>();
    for (let i = 0; i + 1 < positions.length; i++) {
      if (expectedPointsLost(positions, evals, i) >= SUSPICIOUS_LOSS) {
        before.add(i);
        if (!positions[i + 1]!.terminal) after.add(i + 1);
      }
    }
    const deep = [
      ...unique([...before].map((i) => positions[i]!)).map((p) => ({ p, multiPv: 2 })),
      ...unique([...after].filter((i) => !before.has(i)).map((i) => positions[i]!)).map((p) => ({ p, multiPv: 1 })),
    ].filter(({ p, multiPv }) => !this.cached(p.key, multiPv, config.pass2Depth));
    progress.total += deep.length;
    await this.runAll(deep, config.workers, async ({ p, multiPv }) => {
      await this.evaluate(pool, p, config.pass2Depth, multiPv);
      progress.done++;
    });

    this.deps.db
      .prepare(
        `UPDATE game_analysis SET status = 'done', priority = 0, plies = ?, pass1_depth = ?, pass2_depth = ?, done_at = ?
         WHERE url = ?`,
      )
      .run(positions.length - 1, config.pass1Depth, config.pass2Depth, this.deps.now(), url);
    this.deps.onGameDone?.(url);
    return todo1.length;
  }

  /** Evaluates a position, using the cache or a search already in flight when possible, and stores the result. */
  private evaluate(pool: EnginePool, p: GamePosition, depth: number, multiPv: number): Promise<Evaluation> {
    const cached = this.cached(p.key, multiPv, depth);
    if (cached) return Promise.resolve(cached);
    const id = `${p.key}|${depth}|${multiPv}`;
    let search = this.inflight.get(id);
    if (!search) {
      search = pool
        .analyse({ fen: p.fen, depth, multiPv })
        .then((ev) => {
          this.store(p.key, multiPv, ev);
          return ev;
        })
        .finally(() => this.inflight.delete(id));
      this.inflight.set(id, search);
    }
    return search;
  }

  /** Seconds of wall time per game position at these settings, as measured on this Mac (or a starting guess). */
  private secondsPerPosition(config: AnalysisConfig): number {
    const row = this.deps.db.prepare("SELECT value FROM app_state WHERE key = ?").get(paceKey(config)) as
      | { value: string }
      | undefined;
    if (row) return Number(row.value);
    // Unmeasured settings: scale the guess by engine count.
    return (DEFAULT_SECONDS_PER_POSITION * 8) / Math.max(1, config.workers);
  }

  private recordPace(secondsPerPosition: number, config: AnalysisConfig) {
    this.setState(paceKey(config), secondsPerPosition.toFixed(4));
  }

  /** Runs `task` over `items` with up to `workers` in flight, stopping early (by throwing Paused) if paused. */
  private async runAll<T>(items: T[], workers: number, task: (item: T) => Promise<void>) {
    let next = 0;
    let pausedHit = false;
    const worker = async () => {
      while (next < items.length) {
        if (this.stopped || this.paused() || this.held()) {
          pausedHit = true;
          return;
        }
        await task(items[next++]!);
      }
    };
    await Promise.all(Array.from({ length: Math.min(workers, items.length) }, worker));
    if (pausedHit) throw new Paused();
  }

  /** A cached evaluation of `key` with at least `multipv` lines at at least `depth`. */
  cached(key: string, multipv: number, depth: number): Evaluation | null {
    const row = this.deps.db
      .prepare(
        `SELECT depth, lines FROM position_evals WHERE key = ? AND multipv >= ? AND depth >= ?
         ORDER BY depth DESC LIMIT 1`,
      )
      .get(key, multipv, depth) as { depth: number; lines: string } | undefined;
    return row ? { depth: row.depth, lines: JSON.parse(row.lines) } : null;
  }

  /** Saves an evaluation (kept only if at least as deep as what is stored). */
  storeEvaluation(key: string, multipv: number, ev: Evaluation) {
    this.store(key, multipv, ev);
  }

  /** Pauses background analysis for `ms` (extended by each call) so Game Review gets the CPU. Not persisted. */
  holdFor(ms: number) {
    this.holdUntil = Math.max(this.holdUntil, Date.now() + ms);
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => this.kick(), this.holdUntil - Date.now() + 10);
    this.holdTimer.unref?.();
  }

  private held(): boolean {
    return Date.now() < this.holdUntil;
  }

  private store(key: string, multipv: number, ev: Evaluation) {
    this.deps.db
      .prepare(
        `INSERT INTO position_evals (key, multipv, depth, lines) VALUES (?, ?, ?, ?)
         ON CONFLICT (key, multipv) DO UPDATE SET depth = excluded.depth, lines = excluded.lines
         WHERE excluded.depth >= position_evals.depth`,
      )
      .run(key, multipv, ev.depth, JSON.stringify(ev.lines));
  }

  private plies(url: string): number {
    const known = this.deps.db.prepare("SELECT plies FROM game_analysis WHERE url = ? AND plies IS NOT NULL").get(url) as
      | { plies: number }
      | undefined;
    if (known) return known.plies;
    const row = this.deps.db.prepare("SELECT pgn FROM imported_games WHERE url = ?").get(url) as { pgn: string } | undefined;
    return row ? countPlies(row.pgn) : 0;
  }
}

class BadGame extends Error {}

// "searched-": paces stored under the older "pace:" keys counted cached positions too, so they are ignored.
const paceKey = (c: AnalysisConfig) => `searched-pace:${c.pass1Depth}:${c.pass2Depth}:${c.workers}`;

function unique(positions: GamePosition[]): GamePosition[] {
  const seen = new Set<string>();
  return positions.filter((p) => !seen.has(p.key) && seen.add(p.key));
}

/** The side to move's score in a position, including terminal positions. */
function scoreAt(p: GamePosition, evals: Map<string, Evaluation>): Score | null {
  if (p.terminal === "checkmate") return { mate: 0 };
  if (p.terminal === "stalemate") return { cp: 0 };
  return evals.get(p.key)?.lines[0]?.score ?? null;
}

/** Expected Points the mover lost with the move played from position `i`. */
export function expectedPointsLost(positions: GamePosition[], evals: Map<string, Evaluation>, i: number): number {
  const before = scoreAt(positions[i]!, evals);
  const after = scoreAt(positions[i + 1]!, evals);
  if (!before || !after) return 0;
  return winChance(before) - (1 - winChance(after));
}
