import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { checkOllama, checkStockfish } from "./tools.ts";

// The real tool checks, run against a fake UCI engine and a fake Ollama.

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "coach-tools-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function script(name: string, body: string) {
  const path = join(dir, name);
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
}

describe("checkStockfish", () => {
  it("is ok when the engine answers uciok", async () => {
    const path = await script(
      "fake-engine",
      'read line; echo "id name Stockfish 18"; echo "id author T. Romstad"; echo "uciok"; sleep 5',
    );
    // Generous timeout: other test files run real Stockfish at the same time.
    expect(await checkStockfish(path, 15_000)).toEqual({ ok: true, detail: "Stockfish 18 is ready." });
  });

  it("reports a missing binary", async () => {
    const res = await checkStockfish(join(dir, "does-not-exist"));
    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/not found/);
  });

  it("times out on a program that never speaks UCI", async () => {
    const path = await script("silent", "sleep 5");
    const res = await checkStockfish(path, 200);
    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/No UCI response/);
  });
});

describe("checkOllama", () => {
  let server: Server;
  let url: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/api/tags") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ models: [{ name: "qwen3:14b" }, { name: "llama3.2:latest" }] }));
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("is ok when the model is installed", async () => {
    expect((await checkOllama(url, "qwen3:14b")).ok).toBe(true);
  });

  it("accepts a model name without the :latest tag", async () => {
    expect((await checkOllama(url, "llama3.2")).ok).toBe(true);
  });

  it("reports a model that isn't installed", async () => {
    const res = await checkOllama(url, "mistral");
    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/ollama pull mistral/);
  });

  it("reports when no model is set", async () => {
    expect((await checkOllama(url, "")).detail).toMatch(/no model is set/);
  });

  it("reports when Ollama isn't running", async () => {
    const res = await checkOllama("http://127.0.0.1:1", "qwen3:14b");
    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/not reachable/);
  });
});
