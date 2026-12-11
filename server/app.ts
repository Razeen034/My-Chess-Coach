import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { validateSettings, type SettingsStore } from "./settings.ts";
import type { ToolChecks } from "./tools.ts";
import type { Db } from "./db.ts";
import type { ChessComClient } from "./chesscom.ts";
import { syncGames, UnknownPlayerError, type SyncResult } from "./importer.ts";
import { listGames, ratingHistory } from "./games.ts";
import { AnalysisService, type AnalysisConfig, type Scope } from "./analysis.ts";
import type { Engine } from "./engine.ts";
import { buildReview, cutToTenth, listSummary } from "./review.ts";
import { PuzzleCollector, collectPuzzles, puzzleCounts } from "./puzzles.ts";
import { gameOpening, openingBook, type OpeningBook } from "./openings.ts";
import { LiveService } from "./liveService.ts";
import type { LiveSearcher } from "./live.ts";
import { Chess } from "chess.js";
import { explain, type ErrorMove, type WordingModel } from "./explainer.ts";

export type AppDeps = {
  settings: SettingsStore;
  tools: ToolChecks;
  db: Db;
  /** Builds a Chess.com client that identifies itself with the Player's contact email. */
  chessCom: (contactEmail: string) => ChessComClient;
  /** Built browser app to serve, if any. */
  webDir?: string;
  /** Starts one chess engine process. */
  engines: (config: AnalysisConfig) => Engine;
  /** Starts Game Review's strong, streaming engine. */
  liveSearchers: (stockfishPath: string) => LiveSearcher;
  /** Current time in ms; injectable for tests. */
  now?: () => number;
  /** Opening theory for Book moves; injectable so tests can script labels on moves that would be Book. */
  openings?: () => OpeningBook;
  /** The local language model that words the Reasons for the Player's errors (Ollama). */
  wording: WordingModel;
  /** How long to wait for the model before falling back to the rule-based sentences (default 60 s). */
  wordingTimeoutMs?: number;
};

/** The local server API: the seam every feature is tested through. */
export function createApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: false });
  const now = () => (deps.now ?? Date.now)();

  // Puzzles are collected in the background whenever analysis finishes a game, and at startup for any backlog.
  // (The collector only calls back into `analysis` once kicked, after both exist.)
  const puzzles = new PuzzleCollector((max) =>
    collectPuzzles(deps.db, analysis, (deps.openings ?? openingBook)(), now(), max),
  );
  const analysis = new AnalysisService({
    onGameDone: () => puzzles.kick(),
    db: deps.db,
    engines: deps.engines,
    now,
    player: async () => (await deps.settings.load()).chessComUsername.toLowerCase(),
    config: async () => {
      const s = await deps.settings.load();
      return {
        pass1Depth: s.engineDepth,
        pass2Depth: s.deepDepth,
        workers: s.engineWorkers,
        stockfishPath: s.stockfishPath,
      };
    },
  });
  app.decorate("analysis", analysis);
  app.decorate("puzzles", puzzles);
  const live = new LiveService({
    analysis,
    searchers: deps.liveSearchers,
    config: async () => {
      const s = await deps.settings.load();
      return { stockfishPath: s.stockfishPath, threads: s.reviewThreads, seconds: s.reviewSeconds };
    },
  });
  app.addHook("onReady", async () => {
    await analysis.start();
    puzzles.kick();
    // Index the opening book in the background so the first Game Review doesn't wait for it.
    setTimeout(() => openingBook(), 0).unref?.();
  });
  app.addHook("onClose", async () => {
    live.close();
    await analysis.stop();
    await puzzles.stop();
  });

  app.get("/api/settings", async () => deps.settings.load());

  app.put("/api/settings", async (req, reply) => {
    const result = validateSettings(req.body);
    if (!result.ok) return reply.code(400).send({ errors: result.errors });
    await deps.settings.save(result.settings);
    return result.settings;
  });

  app.get("/api/status", async () => {
    const s = await deps.settings.load();
    const [stockfish, ollama] = await Promise.all([
      deps.tools.stockfish(s.stockfishPath),
      deps.tools.ollama(s.ollamaUrl, s.ollamaModel),
    ]);
    return { stockfish, ollama };
  });

  // Only one sync runs at a time; a second request while one is running waits for the same result.
  let running: Promise<SyncResult> | null = null;

  app.post("/api/sync", async (_req, reply) => {
    const s = await deps.settings.load();
    if (!s.chessComUsername) {
      return reply.code(400).send({ error: "Set your Chess.com username in Settings first." });
    }
    running ??= syncGames(deps.db, deps.chessCom(s.contactEmail), s.chessComUsername, { now: now() })
      .then(async (result) => {
        await analysis.onGamesImported();
        return result;
      })
      .finally(() => {
        running = null;
      });
    try {
      return await running;
    } catch (err) {
      if (err instanceof UnknownPlayerError) return reply.code(404).send({ error: err.message });
      return reply.code(502).send({ error: `Couldn't reach Chess.com: ${(err as Error).message}` });
    }
  });

  // Query: from/to (seconds since epoch; from inclusive, to exclusive), limit (1–100, default 20), offset.
  app.get("/api/games", async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const from = optionalInt(q.from);
    const to = optionalInt(q.to);
    const rawLimit = optionalInt(q.limit);
    const rawOffset = optionalInt(q.offset);
    if (from === null || to === null || rawLimit === null || rawOffset === null) {
      return reply.code(400).send({ error: "from, to, limit and offset must be whole numbers." });
    }
    const limit = rawLimit ?? 20;
    const offset = rawOffset ?? 0;
    if (limit < 1 || limit > 100 || offset < 0) {
      return reply.code(400).send({ error: "limit must be 1–100 and offset at least 0." });
    }
    const s = await deps.settings.load();
    if (!s.chessComUsername) return { total: 0, games: [] };
    const page = listGames(deps.db, s.chessComUsername, { range: { from, to }, limit, offset });
    const book = (deps.openings ?? openingBook)();
    const pgnQuery = deps.db.prepare("SELECT pgn FROM imported_games WHERE url = ?");
    const pgnOf = (url: string) => (pgnQuery.get(url) as { pgn: string }).pgn;
    return {
      ...page,
      games: page.games.map((g) => {
        const status = analysis.gameStatus(g.url);
        // Building a review takes ~15 ms, so a page of analysed games is summarised on the spot.
        const built = status === "done" ? buildReview(deps.db, analysis, g.url, book) : null;
        // The opening and Chess.com's accuracy need no analysis of ours, so every game has them.
        const chessCom = g.accuracies?.[g.colour];
        return {
          ...g,
          opening: gameOpening(pgnOf(g.url), book)?.name ?? null,
          chessComAccuracy: chessCom === undefined ? null : cutToTenth(chessCom),
          analysis: status,
          summary: built?.ready ? listSummary(built.review) : null,
        };
      }),
    };
  });

  app.get("/api/ratings", async () => {
    const s = await deps.settings.load();
    return s.chessComUsername ? ratingHistory(deps.db, s.chessComUsername) : [];
  });

  // ---- Game Review ----

  // Query: url. Ready games return the labelled moves; others return their analysis status.
  app.get("/api/review", async (req, reply) => {
    const url = (req.query as { url?: string }).url;
    if (!url) return reply.code(400).send({ error: "url is required." });
    const result = buildReview(deps.db, analysis, url, (deps.openings ?? openingBook)());
    if (!result) return reply.code(404).send({ error: "No Imported Game with that URL." });
    return result;
  });

  // Query: url, ply. The worded explanation of one of the Player's errors, made when the Player opens it.
  app.get("/api/explanation", async (req, reply) => {
    const q = req.query as { url?: string; ply?: string };
    const ply = optionalInt(q.ply);
    if (!q.url || ply === undefined || ply === null) return reply.code(400).send({ error: "url and ply are required." });
    const result = buildReview(deps.db, analysis, q.url, (deps.openings ?? openingBook)());
    if (!result) return reply.code(404).send({ error: "No Imported Game with that URL." });
    if (!result.ready) return reply.code(409).send({ error: "The game isn't analysed yet." });
    const move = result.review.moves[ply - 1];
    if (!move?.reason || !move.bestMove) return reply.code(404).send({ error: "No error of yours at that move." });
    const s = await deps.settings.load();
    return explain(
      { db: deps.db, wording: deps.wording, timeoutMs: deps.wordingTimeoutMs ?? 60_000 },
      move as ErrorMove,
      { url: s.ollamaUrl, model: s.ollamaModel, playerRating: result.review.game.playerRating },
    );
  });

  // Server-sent events: the engine's top 3 moves for `fen`, improving until the search finishes.
  app.get("/api/live", async (req, reply) => {
    const fen = (req.query as { fen?: string }).fen;
    if (!fen || !validFen(fen)) return reply.code(400).send({ error: "A valid FEN is required." });
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    const signal = { cancelled: false };
    req.raw.on("close", () => live.cancel(signal));
    try {
      await live.stream(fen, (view) => res.write(`data: ${JSON.stringify(view)}\n\n`), signal);
    } catch (err) {
      res.write(`event: failure\ndata: ${JSON.stringify({ error: (err as Error).message })}\n\n`);
    }
    res.end();
  });

  // ---- Training ----

  app.get("/api/training", async () => {
    puzzles.kick(); // picks up anything a failed run left behind; does nothing when all is collected
    return puzzleCounts(deps.db, now());
  });

  // ---- background analysis ----

  app.get("/api/analysis", async () => analysis.status());

  app.post("/api/analysis/estimate", async (req, reply) => {
    const body = req.body as { scope?: unknown; reanalyse?: unknown } | undefined;
    const scope = parseScope(body?.scope);
    if (!scope) return reply.code(400).send({ error: SCOPE_HELP });
    return analysis.estimate(scope, { reanalyse: body?.reanalyse === true });
  });

  app.post("/api/analysis/apply", async (req, reply) => {
    const scope = parseScope((req.body as { scope?: unknown } | undefined)?.scope);
    if (!scope) return reply.code(400).send({ error: SCOPE_HELP });
    await analysis.apply(scope);
    return analysis.status();
  });

  app.post("/api/analysis/reanalyse", async (req, reply) => {
    const scope = parseScope((req.body as { scope?: unknown } | undefined)?.scope);
    if (!scope) return reply.code(400).send({ error: SCOPE_HELP });
    await analysis.reanalyse(scope);
    return analysis.status();
  });

  app.post("/api/analysis/game", async (req, reply) => {
    const url = (req.body as { url?: unknown } | undefined)?.url;
    if (typeof url !== "string" || !analysis.analyseGame(url)) {
      return reply.code(404).send({ error: "No Imported Game with that URL." });
    }
    return analysis.status();
  });

  app.post("/api/analysis/pause", async () => {
    analysis.pause();
    return analysis.status();
  });

  app.post("/api/analysis/resume", async () => {
    analysis.resume();
    return analysis.status();
  });

  if (deps.webDir && existsSync(deps.webDir)) {
    app.register(fastifyStatic, { root: deps.webDir });
  }

  return app;
}

/** undefined when absent, null when present but not a whole number. */
function optionalInt(v: string | undefined): number | undefined | null {
  if (v === undefined || v === "") return undefined;
  return /^-?\d+$/.test(v) ? Number(v) : null;
}

const SCOPE_HELP =
  'scope must be {kind:"days",days}, {kind:"games",count}, {kind:"range",from?,to?} (seconds) or {kind:"all"}.';

/** Validates an analysis scope from a request body. */
export function parseScope(v: unknown): Scope | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const posInt = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x > 0;
  const optSec = (x: unknown) => x === undefined || (typeof x === "number" && Number.isInteger(x) && x >= 0);
  switch (o.kind) {
    case "all":
      return { kind: "all" };
    case "days":
      return posInt(o.days) && (o.days as number) <= 36_500 ? { kind: "days", days: o.days as number } : null;
    case "games":
      return posInt(o.count) ? { kind: "games", count: o.count as number } : null;
    case "range":
      if (!optSec(o.from) || !optSec(o.to)) return null;
      if (o.from !== undefined && o.to !== undefined && (o.from as number) >= (o.to as number)) return null;
      return { kind: "range", from: o.from as number | undefined, to: o.to as number | undefined };
    default:
      return null;
  }
}

declare module "fastify" {
  interface FastifyInstance {
    analysis: AnalysisService;
    puzzles: PuzzleCollector;
  }
}

function validFen(fen: string): boolean {
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}
