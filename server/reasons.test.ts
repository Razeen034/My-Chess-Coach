import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// Each scenario replaces December's one game (3001) with a scripted game in which the Player is White.
// The scripted engine scores positions by material unless a test says otherwise.
const URL_3001 = "https://www.chess.com/game/live/3001";

let h: Awaited<ReturnType<typeof testHarness>>;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings();
  h.withoutBook();
});
afterEach(() => h.cleanup());

/** Plays `moves` (SAN) as game 3001 with the Player as White, analyses it and returns its reviewed moves. */
async function reviewGame(moves: string[]) {
  const dec = h.chessCom.monthUrl("2026-12");
  const [base] = h.chessCom.games(dec) as Record<string, any>[];
  const pgn = moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(" ") + " *";
  h.chessCom.setMonth(dec, [{ ...base, pgn, white: base!.black, black: base!.white }]);
  await h.app.inject({ method: "POST", url: "/api/sync" });
  await h.analysisIdle();
  const body = (await h.app.inject({ method: "GET", url: `/api/review?url=${encodeURIComponent(URL_3001)}` })).json();
  expect(body.ready).toBe(true);
  return body.review.moves as Array<{ san: string; label: string; byPlayer: boolean; reason: Reason | null }>;
}

type Reason = { facts: Array<{ kind: string; text: string } & Record<string, unknown>> };
const kinds = (r: Reason | null) => r?.facts.map((f) => f.kind);

describe("Reasons for the Player's errors", () => {
  it("names a piece left hanging, and gives no reason for good moves or the opponent's moves", async () => {
    const game = ["e4", "e5", "Ba6", "bxa6"];
    h.engines.scoreAfter(game.slice(0, 3), { cp: 400 }); // after 2.Ba6 Black wins a bishop
    h.engines.bestMoveAfter(game.slice(0, 3), "b7a6");
    const moves = await reviewGame(game);

    expect(moves[2]).toMatchObject({ san: "Ba6", label: "Blunder" });
    expect(moves[2]!.reason!.facts).toEqual([
      expect.objectContaining({ kind: "hangingPiece", piece: "bishop", square: "a6", capture: "bxa6" }),
    ]);
    expect(moves[2]!.reason!.facts[0]!.text).toBe("Your bishop on a6 is left hanging: bxa6 wins it.");
    expect(moves[0]!.reason).toBeNull();
    expect(moves[3]!.reason).toBeNull(); // the opponent's move
  });

  it("names a checkmate the move allows", async () => {
    const game = ["f3", "e5", "g4", "Qh4#"];
    h.engines.scoreAfter(game.slice(0, 3), { mate: 1 });
    h.engines.bestMoveAfter(game.slice(0, 3), "d8h4");
    const moves = await reviewGame(game);

    expect(moves[2]).toMatchObject({ san: "g4", label: "Blunder" });
    expect(moves[2]!.reason!.facts).toEqual([
      { kind: "allowedMate", inMoves: 1, line: ["Qh4#"], text: "This lets your opponent checkmate you in one move: Qh4#." },
    ]);
  });

  it("names an opponent's threat the move ignored", async () => {
    const game = ["e4", "d5", "a3", "dxe4"];
    h.engines.bestMoveAfter(game.slice(0, 2), "e4d5");
    h.engines.scoreAfter(game.slice(0, 3), { cp: 250 });
    h.engines.bestMoveAfter(game.slice(0, 3), "d5e4");
    const moves = await reviewGame(game);

    expect(moves[2]!.label).toMatch(/Mistake|Blunder/);
    expect(moves[2]!.reason!.facts).toEqual([
      {
        kind: "ignoredThreat",
        piece: "pawn",
        square: "e4",
        capture: "dxe4",
        text: "Your opponent was threatening dxe4, winning your pawn on e4, and this move didn't deal with it.",
      },
    ]);
  });

  it("names a free piece the Player could have taken", async () => {
    const game = ["e4", "e5", "Nf3", "Qh4", "a3"]; // 2...Qh4 puts the queen where the knight can take it
    h.engines.bestMoveAfter(game.slice(0, 4), "f3h4");
    h.engines.scoreAfter(game.slice(0, 5), { cp: 400 });
    h.engines.bestMoveAfter(game.slice(0, 5), "h4h5"); // the queen escapes
    const moves = await reviewGame(game);

    expect(moves[4]).toMatchObject({ san: "a3", label: "Blunder" });
    expect(moves[4]!.reason!.facts).toEqual([
      {
        kind: "missedCapture",
        piece: "queen",
        square: "h4",
        move: "Nxh4",
        undefended: true,
        text: "You could have taken the undefended queen on h4 with Nxh4.",
      },
    ]);
  });

  it("names a fork the Player missed", async () => {
    const game = ["e4", "Nc6", "Nf3", "d6", "d4", "Be6", "a3"]; // 4.d5 would fork the knight and bishop
    h.engines.bestMoveAfter(game.slice(0, 6), "d4d5", ["Ne5", "dxe6", "fxe6"]);
    h.engines.scoreAfter(game.slice(0, 7), { cp: 400 });
    h.engines.bestMoveAfter(game.slice(0, 7), "a7a6");
    const moves = await reviewGame(game);

    expect(moves[6]).toMatchObject({ san: "a3", label: "Blunder" });
    expect(moves[6]!.reason!.facts).toEqual([
      {
        kind: "missedFork",
        move: "d5",
        targets: [
          { piece: "knight", square: "c6" },
          { piece: "bishop", square: "e6" },
        ],
        text: "You missed a fork: d5 attacks the knight on c6 and the bishop on e6 at once.",
      },
    ]);
  });

  it("explains a Miss: what the opponent's error allowed, here a mate in one", async () => {
    const game = ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qe2"]; // 3...Nf6?? allows 4.Qxf7#
    h.engines.scoreAfter(game.slice(0, 6), { mate: 1 });
    h.engines.bestMoveAfter(game.slice(0, 6), "h5f7");
    h.engines.bestMoveAfter(game.slice(0, 7), "f8c5"); // after 4.Qe2 the position is level again
    const moves = await reviewGame(game);

    expect(moves[5]).toMatchObject({ san: "Nf6", label: "Blunder", reason: null });
    expect(moves[6]).toMatchObject({ san: "Qe2", label: "Miss" });
    expect(moves[6]!.reason!.facts).toEqual([
      {
        kind: "missedPunishment",
        opponentMove: "Nf6",
        opponentLabel: "Blunder",
        move: "Qxf7#",
        text: "Your opponent's Nf6 was a blunder: it allowed Qxf7#, and this move let the chance go.",
      },
      { kind: "missedMate", inMoves: 1, line: ["Qxf7#"], text: "You had checkmate in one move: Qxf7#." },
    ]);
  });

  it("names material the opponent's reply wins when no single piece was hanging", async () => {
    const game = ["Nc3", "d5", "d3", "e6", "Be3"]; // 3.Be3 allows ...d4, forking the knight and bishop
    h.engines.bestMoveAfter(game.slice(0, 4), "g1f3");
    h.engines.scoreAfter(game.slice(0, 5), { cp: 400 });
    h.engines.bestMoveAfter(game.slice(0, 5), "d5d4", ["Bd2", "dxc3", "Bxc3"]);
    const moves = await reviewGame(game);

    expect(moves[4]).toMatchObject({ san: "Be3", label: "Blunder" });
    expect(moves[4]!.reason!.facts).toEqual([
      {
        kind: "materialLost",
        pawns: 2,
        line: ["d4", "Bd2", "dxc3", "Bxc3"],
        text: "After your opponent's best reply, d4, you lose material worth 2 pawns.",
      },
    ]);
  });

  it("still gives a reason when no rule names the problem", async () => {
    const game = ["e4", "e5", "a3"];
    h.engines.bestMoveAfter(game.slice(0, 2), "g1f3");
    h.engines.scoreAfter(game.slice(0, 3), { cp: 200 });
    h.engines.bestMoveAfter(game.slice(0, 3), "b8c6");
    const moves = await reviewGame(game);

    expect(moves[2]!.label).toMatch(/Mistake|Blunder/);
    const { facts } = moves[2]!.reason!;
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ kind: "positionWorse", expectedPointsBefore: 0.5 });
    expect(facts[0]!.text).toMatch(/^This move makes your position worse: your Expected Points drop from 0\.50 to 0\.\d\d\.$/);
  });

  it("doesn't call a piece hanging when taking it back only evens a trade", async () => {
    const game = ["e4", "d5", "exd5", "Qxd5"];
    h.engines.scoreAfter(game.slice(0, 3), { cp: 200 });
    h.engines.bestMoveAfter(game.slice(0, 3), "d8d5");
    const moves = await reviewGame(game);

    expect(moves[2]!.label).toMatch(/Mistake|Blunder/);
    expect(kinds(moves[2]!.reason)).toEqual(["positionWorse"]);
  });

  it("names a defended piece the Best Move wins, and not an even trade", async () => {
    const game = ["e4", "e5", "Nf3", "Nc6", "c3", "Nd4", "a3"]; // 3...Nd4 can be taken by the c-pawn
    h.engines.scoreAfter(game.slice(0, 7), { cp: 400 });
    h.engines.bestMoveAfter(game.slice(0, 7), "g8f6");
    h.engines.bestMoveAfter(game.slice(0, 6), "c3d4");
    const moves = await reviewGame(game);
    expect(moves[6]!.reason!.facts).toEqual([
      expect.objectContaining({ kind: "missedCapture", undefended: false, text: "You could have won the knight on d4 with cxd4." }),
    ]);
  });

  it("doesn't call a Best Move capture that only trades a missed capture", async () => {
    const game = ["e4", "e5", "Nf3", "Nc6", "a3", "Nd4", "h3"];
    h.engines.scoreAfter(game.slice(0, 7), { cp: 400 });
    h.engines.bestMoveAfter(game.slice(0, 7), "g8f6");
    h.engines.bestMoveAfter(game.slice(0, 6), "f3d4"); // Nxd4 exd4 is knight for knight
    const moves = await reviewGame(game);
    expect(kinds(moves[6]!.reason)).toEqual(["positionWorse"]);
  });
});
