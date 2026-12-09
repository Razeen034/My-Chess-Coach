import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFile } from "node:fs/promises";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { testHarness, VALID_SETTINGS as valid } from "./fixtures/testApp.ts";

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
});
afterEach(() => h.cleanup());

describe("settings", () => {
  it("returns defaults before anything is saved", async () => {
    const res = await h.app.inject({ method: "GET", url: "/api/settings" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(DEFAULT_SETTINGS);
  });

  it("saves settings and keeps them across a restart", async () => {
    const put = await h.app.inject({ method: "PUT", url: "/api/settings", payload: valid });
    expect(put.statusCode).toBe(200);

    const res = await (await h.restart()).inject({ method: "GET", url: "/api/settings" });
    expect(res.json()).toEqual(valid);
    expect(JSON.parse(await readFile(h.settingsPath, "utf8"))).toEqual(valid);
  });

  it("trims whitespace", async () => {
    const res = await h.app.inject({
      method: "PUT",
      url: "/api/settings",
      payload: { ...valid, chessComUsername: "  some_player  " },
    });
    expect(res.json().chessComUsername).toBe("some_player");
  });

  it("allows an unfinished setup with empty username and email", async () => {
    const res = await h.app.inject({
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
    ["engineDepth", 5],
    ["engineDepth", 16.5],
    ["engineDepth", "16"],
    ["deepDepth", 12],
    ["engineWorkers", 0],
  ])("rejects an invalid %s (%j) and saves nothing", async (field, value) => {
    const res = await h.app.inject({ method: "PUT", url: "/api/settings", payload: { ...valid, [field]: value } });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toHaveProperty(field);

    const after = await (await h.restart()).inject({ method: "GET", url: "/api/settings" });
    expect(after.json()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("status", () => {
  it("checks Stockfish and Ollama using the saved settings", async () => {
    await h.saveSettings();
    const res = await h.app.inject({ method: "GET", url: "/api/status" });

    expect(res.json()).toEqual({
      stockfish: { ok: true, detail: "ready" },
      ollama: { ok: true, detail: "running" },
    });
    expect(h.toolCalls.stockfish).toEqual([valid.stockfishPath]);
    expect(h.toolCalls.ollama).toEqual([[valid.ollamaUrl, valid.ollamaModel]]);
  });

  it("reports missing tools", async () => {
    await h.saveSettings({ stockfishPath: "/missing/stockfish", ollamaModel: "" });
    const res = await h.app.inject({ method: "GET", url: "/api/status" });
    expect(res.json().stockfish.ok).toBe(false);
    expect(res.json().ollama.ok).toBe(false);
  });
});
