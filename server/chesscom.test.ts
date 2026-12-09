import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { httpChessComClient } from "./chesscom.ts";

// The real HTTP client, run against a local server that behaves like Chess.com.

let server: Server;
let base: string;
const seen: { url: string; ua?: string; ifNoneMatch?: string }[] = [];
let inFlight = 0;
let maxInFlight = 0;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    seen.push({ url: req.url!, ua: req.headers["user-agent"], ifNoneMatch: req.headers["if-none-match"] as string });
    await new Promise((r) => setTimeout(r, 20));
    inFlight--;

    res.setHeader("content-type", "application/json");
    if (req.url === "/pub/player/test_pawn/games/archives") {
      res.end(JSON.stringify({ archives: ["https://api.chess.com/pub/player/test_pawn/games/2026/11"] }));
    } else if (req.url === "/pub/player/test_pawn/games/2026/11") {
      if (req.headers["if-none-match"] === 'W/"v1"') {
        res.statusCode = 304;
        return res.end();
      }
      res.setHeader("etag", 'W/"v1"');
      res.setHeader("last-modified", "Wednesday, 09-Dec-2026 20:45:47 GMT+0000");
      res.end(JSON.stringify({ games: [{ url: "g1" }] }));
    } else if (req.url === "/pub/player/test_pawn/games/2026/12") {
      res.statusCode = 500;
      res.end("{}");
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({ code: 0, message: "not found" }));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const month = "https://api.chess.com/pub/player/test_pawn/games/2026/11";

describe("httpChessComClient", () => {
  it("lists archives, lower-casing the username", async () => {
    const client = httpChessComClient({ contactEmail: "me@example.org", baseUrl: base });
    expect(await client.listArchives("Test_Pawn")).toEqual([month]);
  });

  it("returns null for an unknown player", async () => {
    const client = httpChessComClient({ contactEmail: "", baseUrl: base });
    expect(await client.listArchives("nobody")).toBeNull();
  });

  it("sends a User-Agent with the contact email", async () => {
    seen.length = 0;
    await httpChessComClient({ contactEmail: "me@example.org", baseUrl: base }).listArchives("test_pawn");
    expect(seen[0]!.ua).toBe("MyChessCoach/0.1 (personal app; contact: me@example.org)");
  });

  it("returns games with validators, then not-modified when they still match", async () => {
    const client = httpChessComClient({ contactEmail: "", baseUrl: base });
    const first = await client.fetchMonth(month, null);
    expect(first).toEqual({
      status: "ok",
      games: [{ url: "g1" }],
      validators: { etag: 'W/"v1"', lastModified: "Wednesday, 09-Dec-2026 20:45:47 GMT+0000" },
    });
    if (first.status !== "ok") throw new Error("unreachable");
    expect(await client.fetchMonth(month, first.validators)).toEqual({ status: "not-modified" });
  });

  it("throws on a server error", async () => {
    const client = httpChessComClient({ contactEmail: "", baseUrl: base });
    await expect(client.fetchMonth(month.replace("11", "12"), null)).rejects.toThrow("HTTP 500");
  });

  it("never has two requests in flight at once", async () => {
    maxInFlight = 0;
    const client = httpChessComClient({ contactEmail: "", baseUrl: base });
    await Promise.all([client.listArchives("test_pawn"), client.fetchMonth(month, null), client.listArchives("x")]);
    expect(maxInFlight).toBe(1);
  });
});
