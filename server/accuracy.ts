/**
 * Accuracy: how close a player's moves came to the engine's, as a percentage per game.
 *
 * Chess.com's formula is unpublished, so this is Lichess's published one, worked out from the plain engine
 * win % (no rating; the same number as the evaluation bar). Checked against Chess.com's own accuracy on
 * the Player's games, it tracks Chess.com best of the options tried (see PR for #10).
 */

/** A move's accuracy (0–100) from the mover's win % before and after it (Lichess's curve, with its +1 bonus). */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (winBefore - winAfter)) - 3.166924740191411;
  return Math.min(100, Math.max(0, raw + 1));
}

/**
 * Each side's accuracy for a game, from White's win % (0–100) at the start and after every move.
 * As on Lichess: the average of a mean weighted by how volatile the position was (so moves in sharp
 * positions count more) and a harmonic mean (so one disaster isn't hidden by easy moves).
 * Null for a side that made no moves.
 */
export function gameAccuracy(
  whiteWins: number[],
  firstMover: "white" | "black" = "white",
): { white: number | null; black: number | null } {
  const moves = whiteWins.length - 1;
  const window = Math.min(8, Math.max(2, Math.floor(moves / 10)));
  // One window per move: the first few repeat the opening window, then it slides.
  const head = whiteWins.slice(0, window);
  const windows = [
    ...Array.from({ length: Math.max(0, Math.min(window, whiteWins.length) - 2) }, () => head),
    ...Array.from({ length: Math.max(0, whiteWins.length - window + 1) }, (_, i) => whiteWins.slice(i, i + window)),
  ];
  const weight = (i: number) => Math.min(12, Math.max(0.5, stdDev(windows[i] ?? head)));

  const per: Record<"white" | "black", { acc: number; weight: number }[]> = { white: [], black: [] };
  for (let i = 0; i < moves; i++) {
    const side = (i % 2 === 0) === (firstMover === "white") ? "white" : "black";
    const [before, after] = side === "white" ? [whiteWins[i]!, whiteWins[i + 1]!] : [100 - whiteWins[i]!, 100 - whiteWins[i + 1]!];
    per[side].push({ acc: moveAccuracy(before, after), weight: weight(i) });
  }
  const combine = (xs: { acc: number; weight: number }[]) => {
    if (xs.length === 0) return null;
    const weighted = xs.reduce((s, x) => s + x.acc * x.weight, 0) / xs.reduce((s, x) => s + x.weight, 0);
    // Floored at 1 so a 0 can't make the harmonic mean undefined.
    const harmonic = xs.length / xs.reduce((s, x) => s + 1 / Math.max(1, x.acc), 0);
    return Math.round(((weighted + harmonic) / 2) * 10) / 10;
  };
  return { white: combine(per.white), black: combine(per.black) };
}

function stdDev(xs: number[]): number {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
}
