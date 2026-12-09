import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { DEFAULT_SETTINGS, fileSettingsStore, type Settings } from "./settings.ts";
import type { ToolChecks } from "./tools.ts";

let dir: string;
let settingsPath: string;
let calls: { stockfish: string[]; ollama: [string, string][] };

const toolsStandIn: ToolChecks = {
  async stockfish(path) {
    calls.stockfish.push(path);
    return path.includes("missing") ? { ok: false, detail: "not found" } : { ok: true, detail: "ready" };
  },
  async ollama(url, model) {
    calls.ollama.push([url, model]);
    return model ? { ok: true, detail: "running" } : { ok: false, detail: "no model" };
  },
};

function app() {
  return createApp({ settings: fileSettingsStore(settingsPath), tools: toolsStandIn });
}

const valid: Settings = {
  chessComUsername: "some_player",
  contactEmail: "player@example.com",
  stockfishPath: "/usr/local/bin/stockfish",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "qwen3:14b",
  engineMsPerPosition: 500,
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "coach-test-"));
  settingsPath = join(dir, "settings.local.json");
  calls = { stockfish: [], ollama: [] };
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("settings", () => {
  it("returns defaults before anything is saved", async () => {
    const res = await app().inject({ method: "GET", url: "/api/settings" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(DEFAULT_SETTINGS);
  });

  it("saves settings and keeps them across a restart", async () => {
    const put = await app().inject({ method: "PUT", url: "/api/settings", payload: valid });
    expect(put.statusCode).toBe(200);

    const restarted = app();
    const res = await restarted.inject({ method: "GET", url: "/api/settings" });
    expect(res.json()).toEqual(valid);
    expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual(valid);
  });

  it("trims whitespace", async () => {
    const res = await app().inject({
      method: "PUT",
      url: "/api/settings",
      payload: { ...valid, chessComUsername: "  some_player  " },
    });
    expect(res.json().chessComUsername).toBe("some_player");
  });

  it("allows an unfinished setup with empty username and email", async () => {
    const res = await app().inject({
      method: "PUT",
      url: "/api/settings",
      payload: { ...valid, chessComUsername: "", contactEmail: "" },
    });
    expect(res.statusCode).toBe(200);
  });

  it.each([
    ["chessComUsername", "no spaces allowed"],
    ["contactEmail", "not-an-email"],
    ["stockfishPath", ""],
    ["ollamaUrl", "localhost:11434"],
    ["engineMsPerPosition", 10],
    ["engineMsPerPosition", 1.5],
    ["engineMsPerPosition", "500"],
  ])("rejects an invalid %s (%j) and saves nothing", async (field, value) => {
    const res = await app().inject({ method: "PUT", url: "/api/settings", payload: { ...valid, [field]: value } });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toHaveProperty(field);

    const after = await app().inject({ method: "GET", url: "/api/settings" });
    expect(after.json()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("status", () => {
  it("checks Stockfish and Ollama using the saved settings", async () => {
    await app().inject({ method: "PUT", url: "/api/settings", payload: valid });
    const res = await app().inject({ method: "GET", url: "/api/status" });

    expect(res.json()).toEqual({
      stockfish: { ok: true, detail: "ready" },
      ollama: { ok: true, detail: "running" },
    });
    expect(calls.stockfish).toEqual([valid.stockfishPath]);
    expect(calls.ollama).toEqual([[valid.ollamaUrl, valid.ollamaModel]]);
  });

  it("reports missing tools", async () => {
    await app().inject({
      method: "PUT",
      url: "/api/settings",
      payload: { ...valid, stockfishPath: "/missing/stockfish", ollamaModel: "" },
    });
    const res = await app().inject({ method: "GET", url: "/api/status" });
    expect(res.json().stockfish.ok).toBe(false);
    expect(res.json().ollama.ok).toBe(false);
  });
});
