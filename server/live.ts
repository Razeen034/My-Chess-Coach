import { spawn } from "node:child_process";
import { Chess } from "chess.js";
import { parseInfo, type Evaluation, type Line } from "./engine.ts";

export type LiveRequest = {
  fen: string;
  multiPv: number;
  threads: number;
  hashMb: number;
  movetimeMs: number;
};

/** A snapshot of a search in progress (or finished). */
export type LiveSnapshot = Evaluation & { nodes: number };

/**
 * One strong engine for Game Review: many threads, a big hash, and results streamed as the search deepens.
 * One search at a time; starting a new one stops the old one first.
 */
export type LiveSearcher = {
  /** Resolves with the final snapshot; `stopped` is true when it was cut short by stop(). */
  search(req: LiveRequest, onUpdate: (s: LiveSnapshot) => void): Promise<{ result: LiveSnapshot | null; stopped: boolean }>;
  stop(): void;
  close(): void;
};

export function stockfishLive(path: string): LiveSearcher {
  const child = spawn(path, [], { stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let onLine: ((l: string) => void) | null = null;
  let dead: Error | null = null;
  const lineWaiters: { match: (l: string) => boolean; resolve: () => void; reject: (e: Error) => void }[] = [];

  const fail = (err: Error) => {
    dead ??= err;
    for (const w of lineWaiters.splice(0)) w.reject(err);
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
      const i = lineWaiters.findIndex((w) => w.match(line));
      if (i >= 0) lineWaiters.splice(i, 1)[0]!.resolve();
    }
  });
  const send = (cmd: string) => child.stdin.write(cmd + "\n");
  const waitFor = (match: (l: string) => boolean) =>
    new Promise<void>((resolve, reject) => (dead ? reject(dead) : lineWaiters.push({ match, resolve, reject })));

  const options = { threads: 0, hashMb: 0, multiPv: 0 };
  let chain: Promise<unknown> = (async () => {
    send("uci");
    await waitFor((l) => l === "uciok");
  })();
  let searching = false;
  let stopRequested = false;

  return {
    search(req, onUpdate) {
      const run = async () => {
        if (req.threads !== options.threads) send(`setoption name Threads value ${(options.threads = req.threads)}`);
        if (req.hashMb !== options.hashMb) send(`setoption name Hash value ${(options.hashMb = req.hashMb)}`);
        if (req.multiPv !== options.multiPv) send(`setoption name MultiPV value ${(options.multiPv = req.multiPv)}`);
        send("isready");
        await waitFor((l) => l === "readyok");

        // Only report complete sets: all requested lines, or every legal move when there are fewer.
        const expected = Math.min(req.multiPv, new Chess(req.fen).moves().length);
        const lines = new Map<number, Line & { depth: number }>();
        let nodes = 0;
        let lastEmittedDepth = 0;
        let snapshot: LiveSnapshot | null = null;
        const take = (): LiveSnapshot | null => {
          const ordered = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
          if (ordered.length === 0) return null;
          return { depth: Math.min(...ordered.map((l) => l.depth)), nodes, lines: ordered.map(({ move, score, pv }) => ({ move, score, pv })) };
        };
        onLine = (l) => {
          const info = parseInfo(l);
          if (!info) return;
          const n = l.match(/ nodes (\d+)/);
          if (n) nodes = Number(n[1]);
          lines.set(info.multipv, info);
          // Emit once every line has reached a new depth, so the reader always sees a consistent set.
          const complete = [...lines.values()].every((x) => x.depth === info.depth);
          if (lines.size === expected && info.multipv === expected && complete && info.depth > lastEmittedDepth) {
            lastEmittedDepth = info.depth;
            snapshot = take();
            if (snapshot) onUpdate(snapshot);
          }
        };
        searching = true;
        send(`position fen ${req.fen}`);
        send(`go movetime ${req.movetimeMs}`);
        await waitFor((l) => l.startsWith("bestmove"));
        searching = false;
        onLine = null;
        const stopped = stopRequested;
        stopRequested = false;
        return { result: snapshot ?? take(), stopped };
      };
      const next = chain.then(run, run);
      chain = next.catch(() => {});
      return next;
    },
    stop() {
      if (!searching) return;
      stopRequested = true;
      send("stop");
    },
    close() {
      try {
        send("quit");
      } catch {
        /* gone */
      }
      setTimeout(() => child.kill(), 200).unref();
    },
  };
}
