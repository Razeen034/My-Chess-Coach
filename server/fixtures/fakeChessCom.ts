import { readFileSync } from "node:fs";
import type { ChessComClient, Validators } from "../chesscom.ts";

const dir = new URL("./chesscom/", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));

/**
 * A Chess.com stand-in serving saved archive responses for the fictional player "test_pawn".
 * Tests can change a month, make a month fail, and inspect what was requested.
 */
export function fakeChessCom() {
  const archives: string[] = load("archives.json").archives;
  const months = new Map<string, { games: unknown[]; etag: string }>();
  for (const url of archives) {
    const name = url.split("/").slice(-2).join("-");
    months.set(url, { games: load(`${name}.json`).games, etag: `W/"${name}-v1"` });
  }
  const failing = new Set<string>();
  let latencyMs = 0;
  const wait = () => new Promise((r) => setTimeout(r, latencyMs));
  const log = { contactEmails: [] as string[], fetched: [] as string[], notModified: [] as string[] };

  const client = (contactEmail: string): ChessComClient => {
    log.contactEmails.push(contactEmail);
    return {
      async listArchives(username) {
        await wait();
        return username === "test_pawn" ? [...archives] : null;
      },
      async fetchMonth(url, previous: Validators | null) {
        await wait();
        if (failing.has(url)) throw new Error("HTTP 500");
        const m = months.get(url);
        if (!m) throw new Error("HTTP 404");
        if (previous?.etag === m.etag) {
          log.notModified.push(url);
          return { status: "not-modified" };
        }
        log.fetched.push(url);
        return { status: "ok", games: structuredClone(m.games), validators: { etag: m.etag, lastModified: null } };
      },
    };
  };

  return {
    client,
    log,
    monthUrl: (yyyyMm: string) => archives.find((u) => u.endsWith(yyyyMm.replace("-", "/")))!,
    setLatency: (ms: number) => {
      latencyMs = ms;
    },
    failMonth: (url: string) => failing.add(url),
    healMonth: (url: string) => failing.delete(url),
    /** Replaces a month's games and bumps its ETag, as Chess.com does when a month gains games. */
    setMonth(url: string, games: unknown[]) {
      const m = months.get(url)!;
      m.games = games;
      m.etag = m.etag.replace(/v(\d+)/, (_, n) => `v${Number(n) + 1}`);
    },
    games: (url: string) => structuredClone(months.get(url)!.games) as Record<string, unknown>[],
  };
}
