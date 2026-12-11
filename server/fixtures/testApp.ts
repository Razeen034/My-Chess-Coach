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
import type { WordingModel } from "../explainer.ts";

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

  const wording = standInModel();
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
      wording: wording.model,
      wordingTimeoutMs: 100,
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
    /** Puts the real opening book back. */
    withBook() {
      book = openingBook();
    },
    /** Moves the test clock forward. */
    advanceTime(ms: number) {
      now += ms;
    },
    chessCom,
    engines,
    toolCalls,
    wording,
    /**
     * Replaces December's one game (3001) with `moves` (SAN), the Player as White, and analyses it.
     * The game's URL is returned.
     */
    async playAsWhite(moves: string[]) {
      const dec = chessCom.monthUrl("2026-12");
      const [base] = chessCom.games(dec) as Record<string, unknown>[];
      const pgn = moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(" ") + " *";
      chessCom.setMonth(dec, [{ ...base, pgn, white: base!.black, black: base!.white }]);
      await app.inject({ method: "POST", url: "/api/sync" });
      await app.ready();
      await app.analysis.idle();
      await app.puzzles.idle();
      return base!.url as string;
    },
    /** Waits until background analysis, and collecting Puzzles from it, have nothing running. */
    async analysisIdle() {
      await app.ready();
      await app.analysis.idle();
      await app.puzzles.idle();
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

/**
 * A stand-in for the local language model: it echoes the prompt it was given, so tests can see exactly
 * what was sent. It can be made to fail, to hang, or to answer with fixed text.
 */
function standInModel() {
  const calls: { prompt: string; model: string; url: string }[] = [];
  let mode: { kind: "echo" } | { kind: "fail"; message: string } | { kind: "hang" } | { kind: "say"; text: string } = { kind: "echo" };
  const model: WordingModel = async ({ prompt, model, url, signal }) => {
    calls.push({ prompt, model, url });
    if (mode.kind === "fail") throw new Error(mode.message);
    if (mode.kind === "say") return mode.text;
    if (mode.kind === "hang") {
      return new Promise<string>((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    return `WORDED: ${prompt}`;
  };
  return {
    model,
    calls,
    echo: () => void (mode = { kind: "echo" }),
    fail: (message = "connection refused") => void (mode = { kind: "fail", message }),
    hang: () => void (mode = { kind: "hang" }),
    say: (text: string) => void (mode = { kind: "say", text }),
  };
}
