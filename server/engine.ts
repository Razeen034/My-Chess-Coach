import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

/** An engine score from the side to move's point of view. */
export type Score = { cp: number } | { mate: number };

export type Line = { move: string; score: Score; pv: string[] };

/** The engine's view of one position: its best lines, strongest first. */
export type Evaluation = { depth: number; lines: Line[] };

export type SearchRequest = { fen: string; depth: number; multiPv: number };

/** One engine process. Searches are run one at a time. */
export type Engine = {
  analyse(req: SearchRequest): Promise<Evaluation>;
  close(): void;
};

export type EngineFactory = () => Engine;

/**
 * Stockfish over UCI. Each search clears the hash first (`ucinewgame`) and uses one thread,
 * so the same position at the same depth always gives the same result.
 */
export function stockfishEngine(path: string, { hashMb = 64 } = {}): Engine {
  const child: ChildProcessWithoutNullStreams = spawn(path, [], { stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let waiter: { match: (line: string) => boolean; resolve: () => void; reject: (e: Error) => void } | null = null;
  let onLine: ((line: string) => void) | null = null;
  let dead: Error | null = null;

  const fail = (err: Error) => {
    dead ??= err;
    waiter?.reject(err);
    waiter = null;
  };
  child.on("error", (err) => fail(new Error(`Stockfish failed to start: ${err.message}`)));
  child.on("exit", (code) => fail(new Error(`Stockfish exited (code ${code})`)));
  child.stdin.on("error", () => {});
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      onLine?.(line);
      if (waiter?.match(line)) {
        const w = waiter;
        waiter = null;
        w.resolve();
      }
    }
  });

  const send = (cmd: string) => child.stdin.write(cmd + "\n");
  const waitFor = (match: (line: string) => boolean) =>
    new Promise<void>((resolve, reject) => {
      if (dead) return reject(dead);
      waiter = { match, resolve, reject };
    });

  let multiPvSet = 0;
  const ready = (async () => {
    send("uci");
    await waitFor((l) => l === "uciok");
    send("setoption name Threads value 1");
    send(`setoption name Hash value ${hashMb}`);
  })();

  // Searches are serialised on this engine.
  let chain: Promise<unknown> = ready;

  return {
    analyse(req) {
      const run = async (): Promise<Evaluation> => {
        if (req.multiPv !== multiPvSet) {
          send(`setoption name MultiPV value ${req.multiPv}`);
          multiPvSet = req.multiPv;
        }
        send("ucinewgame");
        send("isready");
        await waitFor((l) => l === "readyok");

        const lines = new Map<number, Line & { depth: number }>();
        onLine = (l) => {
          const parsed = parseInfo(l);
          if (parsed) lines.set(parsed.multipv, parsed);
        };
        send(`position fen ${req.fen}`);
        send(`go depth ${req.depth}`);
        await waitFor((l) => l.startsWith("bestmove"));
        onLine = null;

        const ordered = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
        if (ordered.length === 0) throw new Error(`Stockfish returned no lines for ${req.fen}`);
        return {
          depth: Math.min(...ordered.map((l) => l.depth)),
          lines: ordered.map(({ move, score, pv }) => ({ move, score, pv })),
        };
      };
      const next = chain.then(run, run);
      chain = next.catch(() => {});
      return next;
    },
    close() {
      try {
        send("quit");
      } catch {
        /* already gone */
      }
      setTimeout(() => child.kill(), 200).unref();
    },
  };
}

/** Parses a UCI `info` line that carries a principal variation. */
export function parseInfo(line: string): (Line & { depth: number; multipv: number }) | null {
  if (!line.startsWith("info ") || !line.includes(" pv ") || / (lower|upper)bound /.test(line)) return null;
  const t = line.split(/\s+/);
  const at = (key: string) => t.indexOf(key);
  const depth = Number(t[at("depth") + 1]);
  const mpvIdx = at("multipv");
  const multipv = mpvIdx >= 0 ? Number(t[mpvIdx + 1]) : 1;
  const sIdx = at("score");
  if (sIdx < 0) return null;
  const kind = t[sIdx + 1];
  const value = Number(t[sIdx + 2]);
  const score: Score = kind === "mate" ? { mate: value } : { cp: value };
  const pv = t.slice(at("pv") + 1);
  if (!pv[0] || Number.isNaN(depth) || Number.isNaN(value)) return null;
  return { depth, multipv, move: pv[0], score, pv };
}

/** Runs searches across several engines in parallel, starting engines lazily. */
export class EnginePool {
  private idle: Engine[] = [];
  private all: Engine[] = [];
  private waiting: ((e: Engine) => void)[] = [];

  constructor(
    private factory: EngineFactory,
    private size: number,
  ) {}

  get capacity() {
    return this.size;
  }

  async analyse(req: SearchRequest): Promise<Evaluation> {
    const engine = await this.acquire();
    try {
      return await engine.analyse(req);
    } catch (err) {
      // A failed engine is dropped and replaced on demand.
      this.all = this.all.filter((e) => e !== engine);
      engine.close();
      this.releaseSlot();
      throw err;
    }
    finally {
      if (this.all.includes(engine)) this.release(engine);
    }
  }

  private acquire(): Promise<Engine> {
    const free = this.idle.pop();
    if (free) return Promise.resolve(free);
    if (this.all.length < this.size) {
      const e = this.factory();
      this.all.push(e);
      return Promise.resolve(e);
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(engine: Engine) {
    const next = this.waiting.shift();
    if (next) next(engine);
    else this.idle.push(engine);
  }

  private releaseSlot() {
    const next = this.waiting.shift();
    if (next) {
      const e = this.factory();
      this.all.push(e);
      next(e);
    }
  }

  close() {
    for (const e of this.all) e.close();
    this.all = [];
    this.idle = [];
  }
}
