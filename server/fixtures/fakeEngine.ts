import { Chess } from "chess.js";
import type { Engine, Evaluation, SearchRequest, Score } from "../engine.ts";
import type { LiveRequest, LiveSearcher, LiveSnapshot } from "../live.ts";
import { positionKey } from "../positions.ts";

const VALUE: Record<string, number> = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };

/**
 * A scripted stand-in for Stockfish. By default a position's score is the material balance for the
 * side to move; tests can override any position's score. Best lines are legal moves, in move-generation order.
 * Every search is logged, and searches can be slowed down to exercise pause and progress.
 */
export function fakeEngines() {
  const overrides = new Map<string, Score>();
  const bestMoves = new Map<string, string>();
  const bestLines = new Map<string, string[]>();
  const runnerUps = new Map<string, Score>();
  const searches: SearchRequest[] = [];
  let latencyMs = 0;
  let failWith: string | null = null;
  let started = 0;
  let inFlight = 0;
  let maxInFlight = 0;

  /** The scripted evaluation of a position: lines in preferred order, scored for the side to move. */
  const evaluate = (fen: string, multiPv: number, depth: number): Evaluation => {
    const chess = new Chess(fen);
    const all = chess.moves({ verbose: true });
    const preferred = bestMoves.get(positionKey(fen));
    const ordered = preferred ? [...all.filter((m) => m.lan === preferred), ...all.filter((m) => m.lan !== preferred)] : all;
    const score = overrides.get(positionKey(fen)) ?? { cp: material(fen) };
    return {
      depth,
      lines: ordered.slice(0, multiPv).map((m, i) => ({
        move: m.lan,
        score: lineScore(fen, score, i),
        pv: i === 0 && bestLines.has(positionKey(fen)) ? bestLines.get(positionKey(fen))! : [m.lan],
      })),
    };
  };

  /** Line `i`'s score: the best score, or the scripted runner-up, or 50 cp worse per line. */
  const lineScore = (fen: string, best: Score, i: number): Score => {
    if (i === 0) return best;
    if (i === 1 && runnerUps.has(positionKey(fen))) return runnerUps.get(positionKey(fen))!;
    return "cp" in best ? { cp: best.cp - 50 * i } : best;
  };

  const liveRequests: LiveRequest[] = [];
  let liveStepMs = 0;
  /** A streaming stand-in: reports depth 10, then depth 20 after `liveStepMs`, unless stopped first. */
  const live = (): LiveSearcher => {
    let stopNow: (() => void) | null = null;
    return {
      async search(req, onUpdate) {
        liveRequests.push(req);
        const first: LiveSnapshot = { ...evaluate(req.fen, req.multiPv, 10), nodes: 1000 };
        onUpdate(first);
        const stopped = await new Promise<boolean>((resolve) => {
          const t = setTimeout(() => resolve(false), liveStepMs);
          stopNow = () => {
            clearTimeout(t);
            resolve(true);
          };
        });
        stopNow = null;
        if (stopped) return { result: first, stopped: true };
        const last: LiveSnapshot = { ...evaluate(req.fen, req.multiPv, 20), nodes: 2000 };
        onUpdate(last);
        return { result: last, stopped: false };
      },
      stop() {
        (stopNow as (() => void) | null)?.();
      },
      close() {},
    };
  };

  const factory = (): Engine => {
    started++;
    return {
      async analyse(req: SearchRequest): Promise<Evaluation> {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));
          if (failWith) throw new Error(failWith);
          searches.push(req);
          return evaluate(req.fen, req.multiPv, req.depth);
        } finally {
          inFlight--;
        }
      },
      close() {},
    };
  };

  return {
    factory,
    live,
    liveRequests,
    /** How long a live search takes between its first and final report. */
    setLiveStep(ms: number) {
      liveStepMs = ms;
    },
    searches,
    /** Sets the score (for the side to move) of the position reached after playing `moves` from the start. */
    scoreAfter(moves: string[], score: Score) {
      const c = new Chess();
      for (const m of moves) c.move(m);
      overrides.set(positionKey(c.fen()), score);
    },
    /** Sets the score of the engine's second-best line in the position reached after playing `moves`. */
    runnerUpAfter(moves: string[], score: Score) {
      const c = new Chess();
      for (const m of moves) c.move(m);
      runnerUps.set(positionKey(c.fen()), score);
    },
    /**
     * Makes `uci` the engine's Best Move in the position reached after playing `moves` (SAN). `line`
     * optionally scripts the rest of its principal variation, in SAN from the position after `uci`.
     */
    bestMoveAfter(moves: string[], uci: string, line: string[] = []) {
      const c = new Chess();
      for (const m of moves) c.move(m);
      const key = positionKey(c.fen());
      bestMoves.set(key, uci);
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      bestLines.set(key, [uci, ...line.map((san) => c.move(san).lan)]);
    },
    setLatency(ms: number) {
      latencyMs = ms;
    },
    fail(message: string | null) {
      failWith = message;
    },
    get started() {
      return started;
    },
    get maxInFlight() {
      return maxInFlight;
    },
  };
}

function material(fen: string): number {
  const [board, side] = fen.split(" ") as [string, string];
  let white = 0;
  for (const ch of board) {
    const v = VALUE[ch.toLowerCase()];
    if (v === undefined) continue;
    white += ch === ch.toUpperCase() ? v : -v;
  }
  return side === "w" ? white : -white;
}
