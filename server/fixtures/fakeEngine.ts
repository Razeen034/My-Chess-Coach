import { Chess } from "chess.js";
import type { Engine, Evaluation, SearchRequest, Score } from "../engine.ts";
import { positionKey } from "../positions.ts";

const VALUE: Record<string, number> = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };

/**
 * A scripted stand-in for Stockfish. By default a position's score is the material balance for the
 * side to move; tests can override any position's score. Best lines are legal moves, in move-generation order.
 * Every search is logged, and searches can be slowed down to exercise pause and progress.
 */
export function fakeEngines() {
  const overrides = new Map<string, Score>();
  const searches: SearchRequest[] = [];
  let latencyMs = 0;
  let failWith: string | null = null;
  let started = 0;
  let inFlight = 0;
  let maxInFlight = 0;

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
          const chess = new Chess(req.fen);
          const moves = chess.moves({ verbose: true }).slice(0, req.multiPv);
          const score = overrides.get(positionKey(req.fen)) ?? { cp: material(req.fen) };
          return {
            depth: req.depth,
            lines: moves.map((m, i) => ({
              move: m.lan,
              score: i === 0 ? score : "cp" in score ? { cp: score.cp - 50 * i } : score,
              pv: [m.lan],
            })),
          };
        } finally {
          inFlight--;
        }
      },
      close() {},
    };
  };

  return {
    factory,
    searches,
    /** Sets the score (for the side to move) of the position reached after playing `moves` from the start. */
    scoreAfter(moves: string[], score: Score) {
      const c = new Chess();
      for (const m of moves) c.move(m);
      overrides.set(positionKey(c.fen()), score);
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
