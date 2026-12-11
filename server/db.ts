import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = DatabaseSync;

const MIGRATIONS: string[] = [
  `CREATE TABLE imported_games (
     url              TEXT PRIMARY KEY,
     player           TEXT NOT NULL,   -- lowercase Chess.com username of the Player
     end_time         INTEGER NOT NULL,
     colour           TEXT NOT NULL CHECK (colour IN ('white','black')),
     opponent         TEXT NOT NULL,
     player_rating    INTEGER NOT NULL,
     opponent_rating  INTEGER NOT NULL,
     result           TEXT NOT NULL CHECK (result IN ('win','loss','draw')),
     time_control     TEXT NOT NULL,
     rated            INTEGER NOT NULL,
     pgn              TEXT NOT NULL,
     accuracy_white   REAL,
     accuracy_black   REAL
   );
   CREATE INDEX imported_games_by_player ON imported_games (player, end_time DESC);
   CREATE TABLE archive_months (
     player         TEXT NOT NULL,
     url            TEXT NOT NULL,
     etag           TEXT,
     last_modified  TEXT,
     PRIMARY KEY (player, url)
   );`,
  // When each archive month was last asked of Chess.com (ms since epoch), so old months can be rechecked weekly.
  `ALTER TABLE archive_months ADD COLUMN checked_at INTEGER;`,
  // Background analysis: a position cache shared by all games, per-game status, and app-level state.
  `CREATE TABLE position_evals (
     key       TEXT NOT NULL,      -- FEN without move counters
     multipv   INTEGER NOT NULL,
     depth     INTEGER NOT NULL,
     lines     TEXT NOT NULL,      -- JSON Line[]
     PRIMARY KEY (key, multipv)
   );
   CREATE TABLE game_analysis (
     url          TEXT PRIMARY KEY REFERENCES imported_games(url),
     status       TEXT NOT NULL CHECK (status IN ('queued','done','failed')),
     priority     INTEGER NOT NULL DEFAULT 0,  -- on-demand games jump the queue
     plies        INTEGER,
     pass1_depth  INTEGER,
     pass2_depth  INTEGER,
     done_at      INTEGER
   );
   CREATE INDEX game_analysis_queue ON game_analysis (status, priority DESC);
   CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // The local model's wording of a Reason, keyed by a hash of the model and the prompt it was given.
  `CREATE TABLE explanations (
     key         TEXT PRIMARY KEY,  -- sha256 of model name and prompt
     text        TEXT NOT NULL,
     created_at  INTEGER NOT NULL
   );`,
  // Training: Puzzles from the Player's errors, where each came from, every try, and which games were collected.
  `CREATE TABLE puzzles (
     id         INTEGER PRIMARY KEY,
     position   TEXT NOT NULL UNIQUE,  -- positionKey of the position before the error
     fen        TEXT NOT NULL,
     label      TEXT NOT NULL CHECK (label IN ('Blunder','Mistake','Miss')),
     weakness   TEXT NOT NULL,
     best_move  TEXT NOT NULL,         -- UCI
     step       INTEGER NOT NULL DEFAULT 0,
     due_day    TEXT,                  -- local calendar day, YYYY-MM-DD
     status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','learning','mastered','withdrawn'))
   );
   CREATE TABLE puzzle_sources (
     puzzle_id  INTEGER NOT NULL REFERENCES puzzles(id),
     url        TEXT NOT NULL REFERENCES imported_games(url),
     ply        INTEGER NOT NULL,
     PRIMARY KEY (puzzle_id, url, ply)
   );
   CREATE TABLE puzzle_attempts (
     id         INTEGER PRIMARY KEY,
     puzzle_id  INTEGER NOT NULL REFERENCES puzzles(id),
     day        TEXT NOT NULL,
     result     TEXT NOT NULL CHECK (result IN ('clean','hinted','failed','repeated'))
   );
   CREATE TABLE training_games (
     url          TEXT PRIMARY KEY REFERENCES imported_games(url),
     analysed_at  INTEGER NOT NULL      -- game_analysis.done_at when its Puzzles were collected
   );`,
];

/** Opens (creating if needed) the coach's SQLite database and brings its schema up to date. */
export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return db;
}
