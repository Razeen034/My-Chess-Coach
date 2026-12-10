import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { ReasonText, ReviewPlaceholder, ReviewView, formatScore, nextError, previousError, summaryShown, whiteWin } from "./GameReview.tsx";
import type { GameReview } from "../../server/review.ts";

const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const afterE5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
const afterQh5 = "rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PP1/RNB1KBNR b KQkq - 1 2";

const review: GameReview = {
  game: {
    url: "https://www.chess.com/game/live/1",
    endTime: 1795000000,
    colour: "white",
    opponent: "rook_raider",
    playerRating: 612,
    opponentRating: 640,
    result: "loss",
    timeControl: "600",
  },
  startFen: start,
  startWhiteScore: { cp: 0 },
  startWhiteWin: 50,
  moves: [
    { ply: 1, moveNumber: 1, colour: "white", byPlayer: true, san: "e4", uci: "e2e4", fenBefore: start, fenAfter: afterE4, label: "Book", expectedPointsBefore: 0.5, expectedPointsAfter: 0.5, expectedPointsLost: 0, bestMove: null, reason: null, whiteScoreAfter: { cp: 0 }, whiteWinAfter: 50, book: true, opening: { eco: "C20", name: "King's Pawn Game" } },
    { ply: 2, moveNumber: 1, colour: "black", byPlayer: false, san: "e5", uci: "e7e5", fenBefore: afterE4, fenAfter: afterE5, label: "Book", expectedPointsBefore: 0.5, expectedPointsAfter: 0.47, expectedPointsLost: 0.03, bestMove: null, reason: null, whiteScoreAfter: { cp: 33 }, whiteWinAfter: 53, book: true, opening: { eco: "C20", name: "King's Pawn Game" } },
    { ply: 3, moveNumber: 2, colour: "white", byPlayer: true, san: "Qh5", uci: "d1h5", fenBefore: afterE5, fenAfter: afterQh5, label: "Mistake", expectedPointsBefore: 0.53, expectedPointsAfter: 0.41, expectedPointsLost: 0.12, bestMove: { uci: "g1f3", san: "Nf3" }, reason: { facts: [{ kind: "positionWorse", expectedPointsBefore: 0.53, expectedPointsAfter: 0.41, text: "No material is lost straight away, but your position gets worse." }] }, whiteScoreAfter: { cp: -98 }, whiteWinAfter: 41, book: false, opening: null },
  ],
  playerErrors: [3],
  summary: {
    accuracy: { white: 52.3, black: 96.1 },
    chessComAccuracy: { white: 48.9, black: 90.2 },
    counts: {
      player: { Brilliant: 0, Great: 0, Best: 0, Excellent: 0, Good: 0, Book: 1, Inaccuracy: 0, Mistake: 1, Miss: 0, Blunder: 0 },
      opponent: { Brilliant: 0, Great: 0, Best: 0, Excellent: 0, Good: 0, Book: 1, Inaccuracy: 0, Mistake: 0, Miss: 0, Blunder: 0 },
    },
  },
  opening: { eco: "C20", name: "King's Pawn Game" },
  leftBookAt: 3,
};

describe("error navigation", () => {
  it("finds the next and previous of the Player's errors", () => {
    // Errors at plies 3, 9, 20: the board stops just before each (positions 2, 8, 19).
    expect(nextError([3, 9, 20], 0)).toBe(2);
    expect(nextError([3, 9, 20], 2)).toBe(8);
    expect(nextError([3, 9, 20], 19)).toBeNull();
    expect(previousError([3, 9, 20], 8)).toBe(2);
    expect(previousError([3, 9, 20], 2)).toBeNull();
  });
});

describe("ReviewView (smoke)", () => {
  const render = (initialPly?: number) =>
    renderToString(<ReviewView review={review} initialPly={initialPly} liveEnabled={false} />).replaceAll("<!-- -->", "");

  it("opens on the Summary card: accuracy and every label's count, for both players", () => {
    const html = render();
    expect(html).toContain("rook_raider");
    expect(html).toContain("King&#x27;s Pawn Game"); // opening name in the header
    expect(html).toContain("left opening theory at move 2. Qh5");
    expect(html).toMatch(/<section class="summary-card"[^>]*>/);
    expect(html).toMatch(/<th scope="row">You<\/th><td class="accuracy">52\.3<span class="hint" title="[^"]*">Chess\.com 48\.9<\/span><\/td>/);
    expect(html).toMatch(/<th scope="row">rook_raider<\/th><td class="accuracy">96\.1<span class="hint" title="[^"]*">Chess\.com 90\.2<\/span><\/td>/);
    // One row per label: its badge, then the Player's and the opponent's counts.
    expect(html).toMatch(/<span class="badge mistake">\? Mistake<\/span><\/th><td>1<\/td><td class="zero">0<\/td>/);
    expect(html).toContain("Start review");
  });

  it("puts the coaching beside the board: evaluation strip, coach card, move list, then the engine's top 3 folded away", () => {
    const html = render(nextError(review.playerErrors, 0)!);
    expect(html).not.toContain('class="summary-card"');
    const panel = html.slice(html.indexOf('class="coach-panel"'));
    const at = (needle: string) => panel.indexOf(needle);
    expect(at('class="eval-graph"')).toBeGreaterThan(0);
    expect(at('class="move-detail"')).toBeGreaterThan(at('class="eval-graph"'));
    expect(at('class="move-list"')).toBeGreaterThan(at('class="move-detail"'));
    expect(at('<details class="top-moves">')).toBeGreaterThan(at('class="move-list"'));
    expect(panel).toMatch(/<details class="top-moves"><summary>Engine&#x27;s top 3 for White/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*?Summary<\/button>/); // the Summary is a button away
  });

  it("steps through the game with icon buttons", () => {
    const html = render(2);
    for (const name of ["Start", "Previous move", "Next move", "End"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*aria-label="${name}"[^>]*><svg`));
    }
  });

  it("shows a Book move as Book, with its opening", () => {
    const html = render(1); // Black's 1...e5
    expect(html).toMatch(/Opponent played<\/span> <strong>1\.\.\. e5<\/strong> <span class="badge book">📖 Book<\/span>/);
    expect(html).toContain("King&#x27;s Pawn Game");
  });

  it("shows grey shapes in the layout while a review loads, announced to screen readers", () => {
    const html = renderToString(<ReviewPlaceholder />);
    expect(html).toContain('class="review review-placeholder"'); // inside a .review, so it follows the same narrow-window rules
    expect(html).toContain('class="review-body placeholder-layout"');
    expect(html).toContain('<span class="visually-hidden" role="status">Loading the review…</span>');
  });

  it("draws the arrows in react-chessboard's arrow layer, which styles.css gives a halo", () => {
    // styles.css finds the arrow layer as the board's only svg with a z-index; this fails if an upgrade moves it.
    const ply = nextError(review.playerErrors, 0)!;
    const html = renderToString(<ReviewView review={review} initialPly={ply} liveEnabled={false} />);
    const layers = [...html.matchAll(/<svg[^>]*style="([^"]*)"/g)].filter((m) => m[1]!.includes("z-index"));
    expect(layers).toHaveLength(1);
    expect(layers[0]![0]).toMatch(/pointer-events:none/);
  });

  it("at the Player's error, shows its label, Expected Points, the Best Move and the reason", () => {
    const ply = nextError(review.playerErrors, 0)!;
    const html = renderToString(<ReviewView review={review} initialPly={ply} liveEnabled={false} />).replaceAll("<!-- -->", "");
    expect(html).toContain("Best was <strong>Nf3</strong>");
    expect(html).toContain('<ul class="reasons"><li>No material is lost straight away, but your position gets worse.</li></ul>');
    expect(html).toMatch(/Your win chance: <strong>53%<\/strong> → <strong>41%<\/strong>/);
    expect(html).toContain("Engine&#x27;s top 3 for White");
    expect(html).toContain("Left opening theory here (after King&#x27;s Pawn Game).");
  });
});

describe("when the Summary card shows", () => {
  it("shows before move 1 unless the Player started the review, and wherever the Summary button opened it", () => {
    expect(summaryShown("auto", 0, false)).toBe(true); // the start of the game
    expect(summaryShown("auto", 5, false)).toBe(false); // any later move
    expect(summaryShown("closed", 0, false)).toBe(false); // "Start review" pressed
    expect(summaryShown("open", 5, false)).toBe(true); // the Summary button, at any move
  });

  it("never covers a line the Player is exploring", () => {
    expect(summaryShown("open", 0, true)).toBe(false);
    expect(summaryShown("auto", 0, true)).toBe(false);
  });
});

describe("ReasonText", () => {
  const reason = review.moves[2]!.reason!;
  it("lists the rule-based sentences until the model's wording arrives", () => {
    const html = renderToString(<ReasonText reason={reason} explanation={null} />);
    expect(html).toBe('<ul class="reasons"><li>No material is lost straight away, but your position gets worse.</li></ul>');
    expect(renderToString(<ReasonText reason={reason} explanation={{ source: "rules", text: "x" }} />)).toBe(html);
  });

  it("shows the model's wording in place of the list", () => {
    const html = renderToString(<ReasonText reason={reason} explanation={{ source: "model", text: "Qh5 comes out too early." }} />);
    expect(html).toBe('<p class="explanation">Qh5 comes out too early.</p>');
  });
});

describe("evaluation bar maths", () => {
  it("turns engine scores into White's win % and a short label", () => {
    expect(whiteWin({ cp: 0 })).toBe(50);
    expect(whiteWin({ cp: 300 })).toBeGreaterThan(70);
    expect(whiteWin({ mate: -2 })).toBe(0);
    expect(formatScore({ cp: 140 })).toBe("+1.4");
    expect(formatScore({ cp: -30 })).toBe("−0.3");
    expect(formatScore({ mate: 3 })).toBe("M3");
    expect(formatScore({ mate: -2 })).toBe("−M2");
  });
});
