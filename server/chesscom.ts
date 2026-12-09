/** Chess.com Published-Data API. Requests are made one at a time, as Chess.com asks. */

export type RawPlayer = { username: string; rating: number; result: string };

/** A game record as Chess.com returns it (only the fields the coach reads). */
export type RawGame = {
  url: string;
  pgn?: string;
  time_class: string;
  time_control: string;
  rules: string;
  rated: boolean;
  end_time: number;
  white: RawPlayer;
  black: RawPlayer;
  accuracies?: { white: number; black: number };
};

export type Validators = { etag: string | null; lastModified: string | null };

export type MonthResponse =
  | { status: "not-modified" }
  | { status: "ok"; games: unknown[]; validators: Validators };

export type ChessComClient = {
  /** Monthly archive URLs, oldest first; null when Chess.com has no such player. */
  listArchives(username: string): Promise<string[] | null>;
  /** One month's games, or not-modified when the validators still match. */
  fetchMonth(archiveUrl: string, previous: Validators | null): Promise<MonthResponse>;
};

export function userAgent(contactEmail: string): string {
  return contactEmail ? `MyChessCoach/0.1 (personal app; contact: ${contactEmail})` : "MyChessCoach/0.1 (personal app)";
}

export function httpChessComClient(opts: { contactEmail: string; baseUrl?: string }): ChessComClient {
  const base = opts.baseUrl ?? "https://api.chess.com";
  const headers = { "user-agent": userAgent(opts.contactEmail), accept: "application/json" };

  // Serialise every request through one chain, so callers can never fire in parallel.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  };

  return {
    listArchives: (username) =>
      serial(async () => {
        const res = await fetch(`${base}/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`, {
          headers,
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Chess.com answered HTTP ${res.status} listing archives.`);
        const body = (await res.json()) as { archives?: unknown };
        if (!Array.isArray(body.archives)) throw new Error("Chess.com archive list was malformed.");
        return body.archives.filter((a): a is string => typeof a === "string");
      }),

    fetchMonth: (archiveUrl, previous) =>
      serial(async () => {
        // Archive URLs come from Chess.com; when testing against another base, keep the path.
        const url = opts.baseUrl ? `${base}${new URL(archiveUrl).pathname}` : archiveUrl;
        const conditional: Record<string, string> = {};
        if (previous?.etag) conditional["if-none-match"] = previous.etag;
        if (previous?.lastModified) conditional["if-modified-since"] = previous.lastModified;
        const res = await fetch(url, { headers: { ...headers, ...conditional } });
        if (res.status === 304) return { status: "not-modified" };
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { games?: unknown };
        if (!Array.isArray(body.games)) throw new Error("malformed month (no games list)");
        return {
          status: "ok",
          games: body.games,
          validators: { etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") },
        };
      }),
  };
}
