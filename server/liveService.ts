import { Chess } from "chess.js";
import type { AnalysisService } from "./analysis.ts";
import type { Evaluation, Score } from "./engine.ts";
import type { LiveSearcher } from "./live.ts";
import { positionKey, winChance } from "./positions.ts";

export type LiveConfig = { stockfishPath: string; threads: number; seconds: number };

export type LiveLineView = {
  move: string;
  san: string;
  /** The engine's line after this move, in SAN (up to 8 half-moves): why the move is good. */
  pvSan: string[];
  /** From the side to move's view. */
  score: Score;
  /** Plain engine win chance for the side to move, 0–100, ignoring rating (like an evaluation bar). */
  winPercent: number;
};

export type LiveView = {
  fen: string;
  sideToMove: "white" | "black";
  depth: number;
  nodes: number;
  /** The engine's top moves for the side to move, strongest first (up to 3). */
  lines: LiveLineView[];
  /** For the evaluation bar: White's win chance 0–100 and the score from White's side. */
  whiteWinPercent: number;
  whiteScore: Score | null;
  /** Game over in this position. */
  terminal: "checkmate" | "stalemate" | "draw" | null;
  done: boolean;
};

export const TOP_MOVES = 3;
/** Background analysis stays paused this long after the last Game Review request. */
export const HOLD_MS = 60_000;

/**
 * Game Review's strong engine: streams improving top-3 evaluations of a position, saves finished ones,
 * and pauses background analysis while the Player is reviewing.
 */
export class LiveService {
  private searcher: LiveSearcher | null = null;
  private searcherPath = "";
  /** The request whose search is running; a newer request replaces it. */
  private current: { cancelled: boolean } | null = null;

  constructor(
    private deps: {
      analysis: AnalysisService;
      searchers: (path: string) => LiveSearcher;
      config: () => Promise<LiveConfig>;
    },
  ) {}

  /**
   * Streams views of `fen` until the search finishes. A newer request, or `cancel(signal)` when the
   * Player has moved on, stops it early; stopped searches are not saved.
   */
  async stream(fen: string, onView: (v: LiveView) => void, signal: { cancelled: boolean } = { cancelled: false }): Promise<void> {
    const chess = new Chess(fen);
    const terminal = chess.isCheckmate() ? "checkmate" : chess.isStalemate() ? "stalemate" : chess.isDraw() ? "draw" : null;
    if (terminal) return onView(terminalView(fen, chess, terminal));

    const key = positionKey(fen);
    const saved = this.deps.analysis.cached(key, TOP_MOVES, 1);
    if (saved) return onView(toView(fen, { ...saved, nodes: 0 }, true));

    this.deps.analysis.holdFor(HOLD_MS);
    const config = await this.deps.config();
    const searcher = this.searcherFor(config.stockfishPath);
    if (this.current) this.current.cancelled = true;
    this.searcher?.stop(); // a newer request wins
    this.current = signal;

    const { result, stopped } = await searcher.search(
      { fen, multiPv: TOP_MOVES, threads: config.threads, hashMb: 1024, movetimeMs: config.seconds * 1000 },
      (snap) => {
        if (!signal.cancelled) onView(toView(fen, snap, false));
      },
    );
    this.deps.analysis.holdFor(HOLD_MS);
    if (result && !stopped) this.deps.analysis.storeEvaluation(key, TOP_MOVES, result);
    if (this.current === signal) this.current = null;
    if (!signal.cancelled && result) onView(toView(fen, result, !stopped));
  }

  /** Stops the search for a request that is no longer wanted (e.g. the Player closed the review). */
  cancel(signal: { cancelled: boolean }) {
    signal.cancelled = true;
    if (this.current === signal) this.searcher?.stop();
  }

  close() {
    this.searcher?.close();
    this.searcher = null;
  }

  private searcherFor(path: string): LiveSearcher {
    if (!this.searcher || this.searcherPath !== path) {
      this.searcher?.close();
      this.searcher = this.deps.searchers(path);
      this.searcherPath = path;
    }
    return this.searcher;
  }
}

export function toView(fen: string, ev: Evaluation & { nodes: number }, done: boolean): LiveView {
  const white = fen.split(" ")[1] === "w";
  const lines = ev.lines.slice(0, TOP_MOVES).map((l) => ({
    move: l.move,
    san: sanLine(fen, [l.move])[0] ?? l.move,
    pvSan: sanLine(fen, l.pv.slice(0, 8)),
    score: l.score,
    winPercent: round1(winChance(l.score) * 100),
  }));
  const best = lines[0];
  const whiteWin = best ? (white ? best.winPercent : round1(100 - best.winPercent)) : 50;
  const whiteScore = best ? (white ? best.score : flipScore(best.score)) : null;
  return { fen, sideToMove: white ? "white" : "black", depth: ev.depth, nodes: ev.nodes, lines, whiteWinPercent: whiteWin, whiteScore, terminal: null, done };
}

function terminalView(fen: string, chess: Chess, terminal: "checkmate" | "stalemate" | "draw"): LiveView {
  const white = chess.turn() === "w";
  const whiteWin = terminal === "checkmate" ? (white ? 0 : 100) : 50;
  return {
    fen,
    sideToMove: white ? "white" : "black",
    depth: 0,
    nodes: 0,
    lines: [],
    whiteWinPercent: whiteWin,
    whiteScore: terminal === "checkmate" ? { mate: 0 } : { cp: 0 },
    terminal,
    done: true,
  };
}

/** Converts a UCI line to SAN, stopping at the first move that doesn't apply. */
function sanLine(fen: string, uci: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const m of uci) {
    try {
      out.push(chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

const flipScore = (s: Score): Score => ("mate" in s ? { mate: -s.mate } : { cp: -s.cp });
const round1 = (x: number) => Math.round(x * 10) / 10;
