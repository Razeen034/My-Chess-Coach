import type { Db } from "./db.ts";
import type { ImportedGame } from "./importer.ts";

/** A time window over game end times, in seconds since epoch: `from` inclusive, `to` exclusive. */
export type DateRange = { from?: number; to?: number };

export type GamePage = { total: number; games: ImportedGame[] };

/** One point on the rating graph: the Player's rating going into a rated game. */
export type RatingPoint = { endTime: number; rating: number; result: "win" | "loss" | "draw" };

function rangeClause({ from, to }: DateRange): { sql: string; params: number[] } {
  const parts: string[] = [];
  const params: number[] = [];
  if (from !== undefined) {
    parts.push("end_time >= ?");
    params.push(from);
  }
  if (to !== undefined) {
    parts.push("end_time < ?");
    params.push(to);
  }
  return { sql: parts.map((p) => ` AND ${p}`).join(""), params };
}

/** A page of the Player's Imported Games within a date range, newest first. */
export function listGames(
  db: Db,
  username: string,
  { range = {}, limit = 20, offset = 0 }: { range?: DateRange; limit?: number; offset?: number } = {},
): GamePage {
  const player = username.toLowerCase();
  const where = rangeClause(range);
  const { n: total } = db
    .prepare(`SELECT COUNT(*) AS n FROM imported_games WHERE player = ?${where.sql}`)
    .get(player, ...where.params) as { n: number };

  const rows = db
    .prepare(
      `SELECT url, end_time, colour, opponent, player_rating, opponent_rating, result, time_control, rated,
              accuracy_white, accuracy_black
       FROM imported_games WHERE player = ?${where.sql}
       ORDER BY end_time DESC LIMIT ? OFFSET ?`,
    )
    .all(player, ...where.params, limit, offset) as Record<string, unknown>[];

  return {
    total,
    games: rows.map((r) => ({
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
    })),
  };
}

/** The Player's rapid rating over time, oldest first. Unrated games are left out: they don't move the rating. */
export function ratingHistory(db: Db, username: string): RatingPoint[] {
  return (
    db
      .prepare(
        `SELECT end_time, player_rating, result FROM imported_games
         WHERE player = ? AND rated = 1 ORDER BY end_time ASC`,
      )
      .all(username.toLowerCase()) as { end_time: number; player_rating: number; result: RatingPoint["result"] }[]
  ).map((r) => ({ endTime: r.end_time, rating: r.player_rating, result: r.result }));
}
