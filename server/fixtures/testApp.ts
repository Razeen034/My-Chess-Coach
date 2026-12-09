import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.ts";
import { fileSettingsStore, type Settings } from "../settings.ts";
import { openDb, type Db } from "../db.ts";
import type { ToolChecks } from "../tools.ts";
import { fakeChessCom } from "./fakeChessCom.ts";

export const VALID_SETTINGS: Settings = {
  chessComUsername: "Test_Pawn",
  contactEmail: "player@example.com",
  stockfishPath: "/usr/local/bin/stockfish",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "qwen3:14b",
  engineMsPerPosition: 500,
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
  const build = () =>
    createApp({ settings: fileSettingsStore(settingsPath), tools, db, chessCom: chessCom.client, now: () => now });
  let app = build();

  return {
    get app() {
      return app;
    },
    restart() {
      app = build();
      return app;
    },
    settingsPath,
    db,
    /** Moves the test clock forward. */
    advanceTime(ms: number) {
      now += ms;
    },
    chessCom,
    toolCalls,
    async saveSettings(patch: Partial<Settings> = {}) {
      const res = await app.inject({ method: "PUT", url: "/api/settings", payload: { ...VALID_SETTINGS, ...patch } });
      if (res.statusCode !== 200) throw new Error(`settings rejected: ${res.body}`);
    },
    async cleanup() {
      db.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
