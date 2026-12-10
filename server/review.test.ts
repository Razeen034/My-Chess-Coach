import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Fixture games play 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5. In game 2004 the Player (Test_Pawn, 625) is White
// against bishop_pair (615); it is inside the default 60-day analysis scope.
const LINE = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"];
const url = (id: string) => `https://www.chess.com/game/live/${id}`;

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
});
// The fixture line is all opening theory, so scenarios that script quality labels empty the book first.
const noBook = () => beforeEach(() => h.withoutBook());
afterEach(() => h.cleanup());

const review = async (id: string) =>
  h.app.inject({ method: "GET", url: `/api/review?url=${encodeURIComponent(url(id))}` });
const syncAndSettle = async () => {
  await h.app.inject({ method: "POST", url: "/api/sync" });
  await h.analysisIdle();
};

describe("Game Review API", () => {
  noBook();
  it("labels every move of an analysed game, from the mover's side", async () => {
    await syncAndSettle();
    const body = (await review("2004")).json();
    expect(body.ready).toBe(true);
    const { game, moves, startFen } = body.review;
    expect(game).toMatchObject({ colour: "white", opponent: "bishop_pair", playerRating: 625, opponentRating: 615 });
    expect(startFen).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    expect(moves.map((m: { san: string }) => m.san)).toEqual(LINE);
    expect(moves.map((m: { colour: string }) => m.colour)).toEqual(["white", "black", "white", "black", "white", "black"]);
    expect(moves.map((m: { byPlayer: boolean }) => m.byPlayer)).toEqual([true, false, true, false, true, false]);
    expect(moves.map((m: { moveNumber: number }) => m.moveNumber)).toEqual([1, 1, 2, 2, 3, 3]);
    // The scripted engine scores every position here as level, so nothing was lost.
    expect(moves.every((m: { label: string; bestMove: unknown }) => m.label === "Best" && m.bestMove === null)).toBe(true);
    expect(moves[0]).toMatchObject({ expectedPointsBefore: 0.5, expectedPointsAfter: 0.5, expectedPointsLost: 0 });
    expect(body.review.playerErrors).toEqual([]);
  });

  it("labels the Player's blunder and shows the Best Move; the opponent's error gets a label only", async () => {
    // After 3.Bc4 the engine says Black is 4 pawns up; the Best Move instead was 3.Bb5.
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 });
    h.engines.bestMoveAfter(LINE.slice(0, 4), "f1b5");
    await syncAndSettle();
    const { moves, playerErrors } = (await review("2004")).json().review;

    const bc4 = moves[4];
    expect(bc4).toMatchObject({ san: "Bc4", byPlayer: true, label: "Blunder", bestMove: { uci: "f1b5", san: "Bb5" } });
    expect(bc4.expectedPointsBefore).toBeCloseTo(0.5, 4);
    expect(bc4.expectedPointsAfter).toBeLessThan(0.3);
    expect(bc4.expectedPointsLost).toBeCloseTo(bc4.expectedPointsBefore - bc4.expectedPointsAfter, 4);
    // For the evaluation bar: from White's side, plain engine win % (Black is 4 pawns up).
    expect(bc4.whiteScoreAfter).toEqual({ cp: -400 });
    expect(bc4.whiteWinAfter).toBeLessThan(25);

    // Black's 3...Bc5 throws the whole advantage back, a Miss: labelled, but no Best Move for the opponent.
    expect(moves[5]).toMatchObject({ san: "Bc5", byPlayer: false, label: "Miss", bestMove: null });
    expect(playerErrors).toEqual([5]);
  });

  it("uses each player's own rating for Expected Points", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 });
    await syncAndSettle();
    const { moves } = (await review("2004")).json().review;
    // Same 400 cp swing, different ratings (625 vs 615): slightly different Expected Points lost.
    expect(moves[4].expectedPointsLost).not.toBe(moves[5].expectedPointsLost);
  });

  it("calls the engine's own move Best even when the evaluation dips", async () => {
    h.engines.bestMoveAfter([], "e2e4");
    h.engines.scoreAfter(LINE.slice(0, 1), { cp: 40 }); // after 1.e4, Black is "slightly better"
    await syncAndSettle();
    const { moves } = (await review("2004")).json().review;
    expect(moves[0]).toMatchObject({ san: "e4", label: "Best", bestMove: null });
    expect(moves[0].expectedPointsLost).toBeGreaterThan(0);
  });

  it("handles a game that ends in checkmate", async () => {
    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    h.chessCom.setMonth(dec, [{ ...base, pgn: "1. f3 e5 2. g4 Qh4# 0-1" }]);
    await syncAndSettle();
    const { moves } = (await review("3001")).json().review;
    expect(moves.at(-1)).toMatchObject({ san: "Qh4#", label: "Best", expectedPointsAfter: 1 });
  });

  it("is not ready until the game is analysed", async () => {
    await syncAndSettle();
    expect((await review("1001")).json()).toEqual({ ready: false, analysis: null }); // outside the scope
    await h.app.inject({ method: "POST", url: "/api/analysis/game", payload: { url: url("1001") } });
    await h.analysisIdle();
    expect((await review("1001")).json().ready).toBe(true);
  });

  it("rejects a missing or unknown game", async () => {
    expect((await h.app.inject({ method: "GET", url: "/api/review" })).statusCode).toBe(400);
    expect((await review("9999")).statusCode).toBe(404);
  });
});

describe("Miss", () => {
  noBook();
  // 2...Nc6 hands White a 4-pawn advantage (Black's Blunder); what White's 3.Bc4 does with it decides the label.
  const gift = () => {
    h.engines.scoreAfter(LINE.slice(0, 4), { cp: 400 });
    h.engines.bestMoveAfter(LINE.slice(0, 3), "g8f6");
  };

  it("is a move that gives back most of what the opponent's error handed over; it shows the Best Move", async () => {
    gift();
    h.engines.bestMoveAfter(LINE.slice(0, 4), "f1b5");
    // After 3.Bc4 the position is level again (the default score).
    await syncAndSettle();
    const { moves, playerErrors } = (await review("2004")).json().review;
    expect(moves[3]).toMatchObject({ san: "Nc6", label: "Blunder" });
    expect(moves[4]).toMatchObject({ san: "Bc4", byPlayer: true, label: "Miss", bestMove: { uci: "f1b5", san: "Bb5" } });
    expect(playerErrors).toEqual([5]); // a "next error" stop
  });

  it("is any error after the opponent's Mistake or Blunder, even one that leaves the mover worse off than before it", async () => {
    gift();
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 }); // now Black is 4 pawns up
    await syncAndSettle();
    expect((await review("2004")).json().review.moves[4]).toMatchObject({ label: "Miss" });
  });

  it("is not given after the opponent's own Miss: the reply to a Miss is a plain error", async () => {
    gift();
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 0 }); // 3.Bc4 throws it back: White's Miss
    h.engines.scoreAfter(LINE.slice(0, 6), { cp: 300 }); // 3...Bc5 then gives White 3 pawns
    await syncAndSettle();
    const { moves } = (await review("2004")).json().review;
    expect(moves[4].label).toBe("Miss");
    expect(moves[5]).toMatchObject({ san: "Bc5", label: "Mistake" }); // not a Miss
  });

  it("needs an error by the opponent just before", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 });
    await syncAndSettle();
    expect((await review("2004")).json().review.moves[4]).toMatchObject({ label: "Blunder" });
  });
});

describe("Great", () => {
  noBook();
  it("is the Best Move that turns a losing position into equal or better after the opponent's error", async () => {
    // After 1...e5 White is 6 pawns up (Black losing); 2.Nf3 throws it away so Black is 1 pawn up; 2...Nc6 is Best.
    h.engines.scoreAfter(LINE.slice(0, 2), { cp: 600 });
    h.engines.scoreAfter(LINE.slice(0, 3), { cp: 100 });
    h.engines.scoreAfter(LINE.slice(0, 4), { cp: -100 });
    h.engines.bestMoveAfter(LINE.slice(0, 3), "b8c6");
    await syncAndSettle();
    expect((await review("2004")).json().review.moves[3]).toMatchObject({ san: "Nc6", label: "Great" });
  });

  it("is not given when the Best Move only keeps a position the mover was not losing", async () => {
    h.engines.scoreAfter(LINE.slice(0, 2), { cp: 150 });
    h.engines.scoreAfter(LINE.slice(0, 3), { cp: 100 });
    h.engines.scoreAfter(LINE.slice(0, 4), { cp: -100 });
    h.engines.bestMoveAfter(LINE.slice(0, 3), "b8c6");
    await syncAndSettle();
    expect((await review("2004")).json().review.moves[3]).toMatchObject({ label: "Best" });
  });

  it("is the only good move, once the engine's second-best move is known (e.g. the position was opened in Game Review)", async () => {
    // After 2.Nf3, 2...Nc6 is Best and keeps the balance; the runner-up leaves Black 3 pawns down.
    h.engines.bestMoveAfter(LINE.slice(0, 3), "b8c6");
    h.engines.runnerUpAfter(LINE.slice(0, 3), { cp: -300 });
    await syncAndSettle();
    expect((await review("2004")).json().review.moves[3]).toMatchObject({ label: "Best" }); // only one line stored

    const fen = (await review("2004")).json().review.moves[3].fenBefore;
    await h.app.inject({ method: "GET", url: `/api/live?fen=${encodeURIComponent(fen)}` });
    expect((await review("2004")).json().review.moves[3]).toMatchObject({ label: "Great" });
  });

  it("is not the only good move when the runner-up is nearly as good", async () => {
    h.engines.bestMoveAfter(LINE.slice(0, 3), "b8c6");
    h.engines.runnerUpAfter(LINE.slice(0, 3), { cp: -40 });
    await syncAndSettle();
    const fen = (await review("2004")).json().review.moves[3].fenBefore;
    await h.app.inject({ method: "GET", url: `/api/live?fen=${encodeURIComponent(fen)}` });
    expect((await review("2004")).json().review.moves[3]).toMatchObject({ label: "Best" });
  });
});

describe("Brilliant", () => {
  noBook();
  // Légal's Mate: 5.Nxe5!! leaves the queen to the bishop on g4; taking it gets White mated.
  const LEGAL = "1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0";
  const BEFORE_NXE5 = ["e4", "e5", "Nf3", "d6", "Bc4", "Bg4", "Nc3", "g6"];
  const playLegal = () => {
    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    h.chessCom.setMonth(dec, [{ ...base, pgn: LEGAL }]);
  };

  it("is a Best Move that sacrifices material without leaving the mover worse", async () => {
    playLegal();
    h.engines.bestMoveAfter(BEFORE_NXE5, "f3e5");
    await syncAndSettle();
    const { moves } = (await review("3001")).json().review;
    expect(moves[8]).toMatchObject({ san: "Nxe5", byPlayer: false, label: "Brilliant" });
  });

  it("is not given for a sacrifice that isn't the Best Move or close to it", async () => {
    playLegal();
    h.engines.bestMoveAfter(BEFORE_NXE5, "d2d3");
    h.engines.scoreAfter([...BEFORE_NXE5, "Nxe5"], { cp: 300 }); // the engine says Nxe5 loses
    await syncAndSettle();
    expect((await review("3001")).json().review.moves[8].label).not.toBe("Brilliant");
  });

  it("is not given from an already completely winning position", async () => {
    playLegal();
    h.engines.bestMoveAfter(BEFORE_NXE5, "f3e5");
    h.engines.scoreAfter(BEFORE_NXE5, { cp: 1500 });
    h.engines.scoreAfter([...BEFORE_NXE5, "Nxe5"], { cp: -1500 });
    await syncAndSettle();
    expect((await review("3001")).json().review.moves[8].label).toBe("Best");
  });

  it("is not given for a Best Move that sacrifices nothing", async () => {
    playLegal();
    h.engines.bestMoveAfter(BEFORE_NXE5.slice(0, 6), "b1c3"); // 4.Nc3: develops, risks nothing
    await syncAndSettle();
    expect((await review("3001")).json().review.moves[6].label).toBe("Best");
  });
});

describe("Book moves and opening names", () => {
  it("marks moves that follow opening theory as Book, alongside their quality label, and names the opening", async () => {
    await syncAndSettle();
    const r = (await review("2004")).json().review;
    expect(r.moves.map((m: { book: boolean }) => m.book)).toEqual([true, true, true, true, true, true]);
    expect(r.moves.map((m: { opening: { name: string } }) => m.opening?.name)).toEqual([
      "King's Pawn Game",
      "King's Pawn Game",
      "King's Knight Opening",
      "King's Knight Opening: Normal Variation",
      "Italian Game",
      "Italian Game: Giuoco Piano",
    ]);
    expect(r.moves.every((m: { label: string }) => m.label === "Book")).toBe(true); // instead of a quality label, as on Chess.com
    expect(r.opening).toEqual({ eco: "C50", name: "Italian Game: Giuoco Piano" });
    expect(r.leftBookAt).toBeNull();
  });

  it("never makes a Book move an error, even if the engine dislikes it", async () => {
    h.engines.scoreAfter(LINE.slice(0, 5), { cp: 400 }); // 3.Bc4 "loses" 4 pawns, but it's theory
    h.engines.bestMoveAfter(LINE.slice(0, 4), "f1b5");
    await syncAndSettle();
    const r = (await review("2004")).json().review;
    expect(r.moves[4]).toMatchObject({ label: "Book", bestMove: null });
    expect(r.moves[5].label).toBe("Book"); // and the reply isn't a Miss
    expect(r.playerErrors).toEqual([]);
  });

  it("shows where a game leaves Book, and never returns to it", async () => {
    const dec = h.chessCom.monthUrl("2026-12");
    const [base] = h.chessCom.games(dec);
    // 1.a3 is Anderssen's Opening; 1...a6 leaves theory; 2.e4 e5 later can't make it Book again.
    h.chessCom.setMonth(dec, [{ ...base, pgn: "1. a3 a6 2. e4 e5 0-1" }]);
    await syncAndSettle();
    const r = (await review("3001")).json().review;
    expect(r.moves.map((m: { book: boolean }) => m.book)).toEqual([true, false, false, false]);
    expect(r.moves[0].opening).toEqual({ eco: "A00", name: "Anderssen's Opening" });
    expect(r.moves[1].opening).toBeNull();
    expect(r.leftBookAt).toBe(2);
    expect(r.opening?.name).toBe("Anderssen's Opening");
  });
});
