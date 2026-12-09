import type { Db } from "./db.ts";
import type { ChessComClient, RawGame, RawPlayer } from "./chesscom.ts";

export type ImportedGame = {
  url: string;
  endTime: number;
  colour: "white" | "black";
  opponent: string;
  playerRating: number;
  opponentRating: number;
  result: "win" | "loss" | "draw";
  timeControl: string;
  rated: boolean;
  accuracies: { white: number; black: number } | null;
};

export type SyncFailure = { month: string; reason: string; game?: string };

export type SyncResult = {
  imported: number;
  /** Months asked of Chess.com this sync. */
  monthsChecked: number;
  /** Of those, months Chess.com said had not changed. */
  monthsUnchanged: number;
  /** Older months not asked about at all, because they were checked recently. */
  monthsSkipped: number;
  failures: SyncFailure[];
};

export type SyncOptions = {
  /** Current time in ms; injectable for tests. */
  now?: number;
};

/** The newest months are always checked, since new games land there. */
const ALWAYS_CHECK_NEWEST = 2;
/** Older months rarely change (only when the Player reviews an old game on Chess.com), so recheck them weekly. */
export const OLD_MONTH_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;

export class UnknownPlayerError extends Error {
  constructor(username: string) {
    super(`Chess.com has no player named "${username}".`);
  }
}

const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

/**
 * Fetches the Player's archive months and stores their standard-chess rapid games as Imported Games.
 * The newest two months are always checked; older ones only if never fetched or last checked over a week ago.
 */
export async function syncGames(
  db: Db,
  client: ChessComClient,
  username: string,
  { now = Date.now() }: SyncOptions = {},
): Promise<SyncResult> {
  const player = username.toLowerCase();
  const archives = await client.listArchives(player);
  if (archives === null) throw new UnknownPlayerError(username);

  const getValidators = db.prepare(
    "SELECT etag, last_modified, checked_at FROM archive_months WHERE player = ? AND url = ?",
  );
  const saveValidators = db.prepare(
    `INSERT INTO archive_months (player, url, etag, last_modified, checked_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (player, url) DO UPDATE SET
       etag = excluded.etag, last_modified = excluded.last_modified, checked_at = excluded.checked_at`,
  );
  const markChecked = db.prepare("UPDATE archive_months SET checked_at = ? WHERE player = ? AND url = ?");
  const upsertGame = db.prepare(
    `INSERT INTO imported_games (url, player, end_time, colour, opponent, player_rating, opponent_rating,
                                 result, time_control, rated, pgn, accuracy_white, accuracy_black)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (url) DO UPDATE SET
       accuracy_white = COALESCE(excluded.accuracy_white, imported_games.accuracy_white),
       accuracy_black = COALESCE(excluded.accuracy_black, imported_games.accuracy_black)`,
  );
  const countBefore = db.prepare("SELECT COUNT(*) AS n FROM imported_games WHERE player = ?");
  const before = (countBefore.get(player) as { n: number }).n;

  const result: SyncResult = { imported: 0, monthsChecked: 0, monthsUnchanged: 0, monthsSkipped: 0, failures: [] };

  // Newest months first, so recent games appear soonest.
  const newestFirst = [...archives].reverse();
  for (const [index, archiveUrl] of newestFirst.entries()) {
    const month = archiveUrl.split("/").slice(-2).join("-");
    const row = getValidators.get(player, archiveUrl) as
      | { etag: string | null; last_modified: string | null; checked_at: number | null }
      | undefined;

    const recentlyChecked = row?.checked_at != null && now - row.checked_at < OLD_MONTH_RECHECK_MS;
    if (index >= ALWAYS_CHECK_NEWEST && recentlyChecked) {
      result.monthsSkipped++;
      continue;
    }
    result.monthsChecked++;

    let response;
    try {
      response = await client.fetchMonth(archiveUrl, row ? { etag: row.etag, lastModified: row.last_modified } : null);
    } catch (err) {
      result.failures.push({ month, reason: (err as Error).message });
      continue; // validators untouched, so the month is retried next sync
    }
    if (response.status === "not-modified") {
      result.monthsUnchanged++;
      markChecked.run(now, player, archiveUrl);
      continue;
    }

    db.exec("BEGIN");
    try {
      for (const raw of response.games) {
        const parsed = parseGame(raw, player);
        if (parsed === "skip") continue;
        if ("error" in parsed) {
          result.failures.push({ month, reason: parsed.error, game: parsed.url });
          continue;
        }
        const g = parsed;
        upsertGame.run(
          g.url, player, g.endTime, g.colour, g.opponent, g.playerRating, g.opponentRating, g.result,
          g.timeControl, g.rated ? 1 : 0, g.pgn, g.accuracies?.white ?? null, g.accuracies?.black ?? null,
        );
      }
      saveValidators.run(player, archiveUrl, response.validators.etag, response.validators.lastModified, now);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      result.failures.push({ month, reason: (err as Error).message });
    }
  }

  result.imported = (countBefore.get(player) as { n: number }).n - before;
  return result;
}

type Parsed = (ImportedGame & { pgn: string }) | { error: string; url?: string } | "skip";

/** Turns one raw Chess.com record into an Imported Game, or says why it can't. Non-rapid and variant games are skipped. */
function parseGame(raw: unknown, player: string): Parsed {
  if (typeof raw !== "object" || raw === null) return { error: "game record is not an object" };
  const g = raw as Partial<RawGame>;
  const url = typeof g.url === "string" ? g.url : undefined;

  if (g.time_class !== "rapid") return "skip";
  if (g.rules !== undefined && g.rules !== "chess") return "skip";

  if (!url) return { error: "game has no URL" };
  if (typeof g.pgn !== "string" || !g.pgn) return { error: "game has no PGN", url };
  if (typeof g.end_time !== "number") return { error: "game has no end time", url };
  if (typeof g.time_control !== "string") return { error: "game has no time control", url };
  const { white, black } = g;
  if (!isPlayer(white) || !isPlayer(black)) return { error: "game is missing player details", url };

  const colour = white.username.toLowerCase() === player ? "white" : black.username.toLowerCase() === player ? "black" : null;
  if (!colour) return { error: "the Player is not in this game", url };
  const [me, them] = colour === "white" ? [white, black] : [black, white];

  const acc = g.accuracies;
  return {
    url,
    pgn: g.pgn,
    endTime: g.end_time,
    colour,
    opponent: them.username,
    playerRating: me.rating,
    opponentRating: them.rating,
    result: me.result === "win" ? "win" : DRAW_RESULTS.has(me.result) ? "draw" : "loss",
    timeControl: g.time_control,
    rated: g.rated !== false,
    accuracies: acc && typeof acc.white === "number" && typeof acc.black === "number" ? { white: acc.white, black: acc.black } : null,
  };
}

function isPlayer(p: unknown): p is RawPlayer {
  const x = p as RawPlayer | undefined;
  return !!x && typeof x.username === "string" && typeof x.rating === "number" && typeof x.result === "string";
}

/** The Player's Imported Games, newest first. */
export function listGames(db: Db, username: string): ImportedGame[] {
  const rows = db
    .prepare(
      `SELECT url, end_time, colour, opponent, player_rating, opponent_rating, result, time_control, rated,
              accuracy_white, accuracy_black
       FROM imported_games WHERE player = ? ORDER BY end_time DESC`,
    )
    .all(username.toLowerCase()) as Record<string, unknown>[];
  return rows.map((r) => ({
    url: r.url as string,
    endTime: r.end_time as number,
    colour: r.colour as "white" | "black",
    opponent: r.opponent as string,
    playerRating: r.player_rating as number,
    opponentRating: r.opponent_rating as number,
    result: r.result as "win" | "loss" | "draw",
    timeControl: r.time_control as string,
    rated: r.rated === 1,
    accuracies:
      r.accuracy_white === null ? null : { white: r.accuracy_white as number, black: r.accuracy_black as number },
  }));
}
