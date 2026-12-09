import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { validateSettings, type SettingsStore } from "./settings.ts";
import type { ToolChecks } from "./tools.ts";

export type AppDeps = {
  settings: SettingsStore;
  tools: ToolChecks;
  /** Built browser app to serve, if any. */
  webDir?: string;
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

  if (deps.webDir && existsSync(deps.webDir)) {
    app.register(fastifyStatic, { root: deps.webDir });
  }

  return app;
}
