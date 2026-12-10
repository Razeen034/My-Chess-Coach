import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.ts";
import { fileSettingsStore, type Settings } from "../settings.ts";
import { openDb, type Db } from "../db.ts";
import type { ToolChecks } from "../tools.ts";
import { fakeChessCom } from "./fakeChessCom.ts";
import { fakeEngines } from "./fakeEngine.ts";
import { buildBook, openingBook, type OpeningBook } from "../openings.ts";

export const VALID_SETTINGS: Settings = {
  chessComUsername: "Test_Pawn",
  contactEmail: "player@example.com",
  stockfishPath: "/usr/local/bin/stockfish",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "qwen3:14b",
  engineDepth: 16,
  deepDepth: 20,
  engineWorkers: 4,
  reviewThreads: 2,
  reviewSeconds: 1,
};

/**
 * Everything a test needs to drive the local server API with stand-ins for the outside world.
 * `restart()` builds a fresh app over the same settings file and database, like reopening the app.
 */
export async function testHarness() {
  const dir = await mkdtemp(join(tmpdir(), "coach-test-"));
  const settingsPath = join(dir, "settings.local.json");
  const db: Db = openDb(":memory:");
  const chessCom = fakeChessCom();
  const engines = fakeEngines();
  const toolCalls = { stockfish: [] as string[], ollama: [] as [string, string][] };

  const tools: ToolChecks = {
    async stockfish(path) {
      toolCalls.stockfish.push(path);
      return path.includes("missing") ? { ok: false, detail: "not found" } : { ok: true, detail: "ready" };
    },
    async ollama(url, model) {
      toolCalls.ollama.push([url, model]);
      return model ? { ok: true, detail: "running" } : { ok: false, detail: "no model" };
    },
  };

  let now = Date.UTC(2026, 11, 9);
  let book: OpeningBook = openingBook();
  const build = () =>
    createApp({
      settings: fileSettingsStore(settingsPath),
      tools,
      db,
      chessCom: chessCom.client,
      engines: engines.factory,
      liveSearchers: () => engines.live(),
      now: () => now,
      openings: () => book,
    });
  let app = build();

  return {
    get app() {
      return app;
    },
    /** Closes the app (stopping analysis) and opens a new one over the same files, like reopening it. */
    async restart() {
      await app.close();
      app = build();
      return app;
    },
    settingsPath,
    db,
    /** Empties the opening book, so scripted moves get quality labels instead of Book. */
    withoutBook() {
      book = buildBook([]);
    },
    /** Moves the test clock forward. */
    advanceTime(ms: number) {
      now += ms;
    },
    chessCom,
    engines,
    toolCalls,
    /** Waits until background analysis has nothing running. */
    async analysisIdle() {
      await app.ready();
      await app.analysis.idle();
    },
    async saveSettings(patch: Partial<Settings> = {}) {
      const res = await app.inject({ method: "PUT", url: "/api/settings", payload: { ...VALID_SETTINGS, ...patch } });
      if (res.statusCode !== 200) throw new Error(`settings rejected: ${res.body}`);
    },
    async cleanup() {
      await app.close();
      db.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
