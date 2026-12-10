import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { gamePositions, positionKey } from "./positions.ts";

/** A named opening line, e.g. { eco: "C50", name: "Italian Game: Giuoco Piano" }. */
export type Opening = { eco: string; name: string };

/** Opening theory: which positions are Book, and the opening name at a position when one ends there. */
export type OpeningBook = {
  /** True for every position reached along any named line. */
  isBook(key: string): boolean;
  /** The name of the line ending at this position (the shortest, when several do). */
  nameAt(key: string): Opening | null;
  size: number;
};

/**
 * The opening a game played: the deepest named line it reached while every move so far was Book.
 * Null when it never was in the book (or the record can't be read). Needs no engine analysis.
 */
export function gameOpening(pgn: string, book: OpeningBook): Opening | null {
  let positions;
  try {
    positions = gamePositions(pgn);
  } catch {
    return null;
  }
  let opening: Opening | null = null;
  for (const p of positions.slice(1)) {
    if (!book.isBook(p.key)) break;
    opening = book.nameAt(p.key) ?? opening;
  }
  return opening;
}

const DATA_DIR = new URL("./data/openings/", import.meta.url);
let cached: OpeningBook | null = null;

/** Lichess's chess-openings dataset (CC0), bundled locally and indexed on first use. */
export function openingBook(): OpeningBook {
  cached ??= buildBook(["a", "b", "c", "d", "e"].map((f) => readFileSync(new URL(`${f}.tsv`, DATA_DIR), "utf8")));
  return cached;
}

export function buildBook(tsvFiles: string[]): OpeningBook {
  const lines: { eco: string; name: string; pgn: string }[] = [];
  for (const file of tsvFiles) {
    for (const row of file.split("\n").slice(1)) {
      const [eco, name, pgn] = row.split("\t");
      if (eco && name && pgn) lines.push({ eco, name, pgn: pgn.trim() });
    }
  }
  // Shorter lines first, so a position's name is its most general opening.
  lines.sort((a, b) => a.pgn.length - b.pgn.length);

  const book = new Set<string>();
  const names = new Map<string, Opening>();
  for (const line of lines) {
    // The dataset's PGN is plain movetext ("1. e4 e5 2. Nf3"): play each SAN token directly.
    const chess = new Chess();
    let ok = true;
    for (const token of line.pgn.split(/\s+/)) {
      if (!token || /^\d+\.+$/.test(token)) continue;
      try {
        chess.move(token);
      } catch {
        ok = false; // skip a malformed line rather than fail the whole book
        break;
      }
      book.add(positionKey(chess.fen()));
    }
    if (!ok) continue;
    const end = positionKey(chess.fen());
    if (!names.has(end)) names.set(end, { eco: line.eco, name: line.name });
  }
  return { isBook: (k) => book.has(k), nameAt: (k) => names.get(k) ?? null, size: book.size };
}
