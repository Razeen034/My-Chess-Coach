import { describe, it, expect, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ollamaWording } from "./explainer.ts";

// A pretend Ollama server: records each request and answers with whatever the test scripted.
let server: Server | null = null;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

async function fakeOllama(answer: (body: Record<string, unknown>) => { status: number; json: unknown }) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      requests.push({ path: req.url!, body });
      const { status, json } = answer(body);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  return { url, requests };
}

const ask = (url: string) =>
  ollamaWording({ prompt: "Facts: ...", model: "qwen3:14b", url, signal: AbortSignal.timeout(2000) });

describe("Ollama wording model", () => {
  it("asks /api/generate for one non-streamed answer without thinking, and returns its text", async () => {
    const o = await fakeOllama(() => ({ status: 200, json: { response: "<think>hmm</think>\nYou left your bishop hanging.", done: true } }));
    expect(await ask(o.url)).toBe("You left your bishop hanging.");
    expect(o.requests).toEqual([
      {
        path: "/api/generate",
        body: expect.objectContaining({ model: "qwen3:14b", prompt: "Facts: ...", stream: false, think: false }),
      },
    ]);
  });

  it("fails when Ollama answers with an error", async () => {
    const o = await fakeOllama(() => ({ status: 404, json: { error: 'model "qwen3:14b" not found' } }));
    await expect(ask(o.url)).rejects.toThrow(/not found/);
  });

  it("asks again without the thinking switch for a model that doesn't support it", async () => {
    const o = await fakeOllama((body) =>
      "think" in body
        ? { status: 400, json: { error: '"llama3.2" does not support thinking' } }
        : { status: 200, json: { response: "You left your bishop hanging." } },
    );
    expect(await ask(o.url)).toBe("You left your bishop hanging.");
    expect(o.requests.map((r) => "think" in r.body)).toEqual([true, false]);
  });
});
