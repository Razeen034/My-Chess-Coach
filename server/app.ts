import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { validateSettings, type SettingsStore } from "./settings.ts";
import type { ToolChecks } from "./tools.ts";
import type { Db } from "./db.ts";
import type { ChessComClient } from "./chesscom.ts";
import { syncGames, UnknownPlayerError, type SyncResult } from "./importer.ts";
import { listGames, ratingHistory } from "./games.ts";

export type AppDeps = {
  settings: SettingsStore;
  tools: ToolChecks;
  db: Db;
  /** Builds a Chess.com client that identifies itself with the Player's contact email. */
  chessCom: (contactEmail: string) => ChessComClient;
  /** Built browser app to serve, if any. */
  webDir?: string;
  /** Current time in ms; injectable for tests. */
  now?: () => number;
};

/** The local server API: the seam every feature is tested through. */
export function createApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: false });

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
    const now = (deps.now ?? Date.now)();
    running ??= syncGames(deps.db, deps.chessCom(s.contactEmail), s.chessComUsername, { now }).finally(() => {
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
    return listGames(deps.db, s.chessComUsername, { range: { from, to }, limit, offset });
  });

  app.get("/api/ratings", async () => {
    const s = await deps.settings.load();
    return s.chessComUsername ? ratingHistory(deps.db, s.chessComUsername) : [];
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
