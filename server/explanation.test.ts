import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testHarness } from "./fixtures/testApp.ts";

// 2.Ba6?? hangs the bishop: the Player's (White's) Blunder at ply 3, with one fact, a hanging piece.
const GAME = ["e4", "e5", "Ba6", "bxa6"];
const FACT = "Your bishop on a6 is left hanging: bxa6 wins it.";

let h: Awaited<ReturnType<typeof testHarness>>;
let url: string;
beforeEach(async () => {
  h = await testHarness();
  await h.saveSettings(); // Ollama at http://localhost:11434 with model qwen3:14b
  h.withoutBook();
  h.engines.scoreAfter(GAME.slice(0, 3), { cp: 400 });
  h.engines.bestMoveAfter(GAME.slice(0, 2), "g1f3");
  h.engines.bestMoveAfter(GAME.slice(0, 3), "b7a6");
  url = await h.playAsWhite(GAME);
});
afterEach(() => h.cleanup());

const explain = (ply: number) =>
  h.app.inject({ method: "GET", url: `/api/explanation?url=${encodeURIComponent(url)}&ply=${ply}` });

describe("Explanations of the Player's errors", () => {
  it("has the local model word the reason finder's facts, and nothing about the position", async () => {
    const res = await explain(3);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toBe("model");
    expect(h.wording.calls).toHaveLength(1);
    const { prompt, model, url: ollamaUrl } = h.wording.calls[0]!;
    expect(model).toBe("qwen3:14b");
    expect(ollamaUrl).toBe("http://localhost:11434");
    expect(body.text).toBe(`WORDED: ${prompt}`); // the stand-in echoes its prompt

    expect(prompt).toContain(FACT);
    expect(prompt).toContain("2. Ba6 (Blunder)");
    expect(prompt).toContain("Best Move: Nf3");
    // No position: no FEN, no PGN, no request to judge or find moves.
    expect(prompt).not.toMatch(/[pnbrqkPNBRQK1-8]+\/[pnbrqkPNBRQK1-8]+\//);
    expect(prompt).not.toContain("1. e4");
  });

  it("words each explanation once, and keeps it after the app restarts", async () => {
    const first = (await explain(3)).json();
    h.wording.say("Something else entirely.");
    expect((await explain(3)).json()).toEqual(first);
    await h.restart();
    expect((await explain(3)).json()).toEqual(first);
    expect(h.wording.calls).toHaveLength(1);
  });

  it("shows the rule-based sentences when the model errors, and asks again next time", async () => {
    h.wording.fail("connect ECONNREFUSED 127.0.0.1:11434");
    expect((await explain(3)).json()).toEqual({ text: FACT, source: "rules" });
    h.wording.echo();
    expect((await explain(3)).json().source).toBe("model");
    expect(h.wording.calls).toHaveLength(2);
  });

  it("shows the rule-based sentences when the model takes too long", async () => {
    h.wording.hang(); // the harness gives up after 100 ms
    expect((await explain(3)).json()).toEqual({ text: FACT, source: "rules" });
  });

  it("doesn't ask a model when none is set", async () => {
    await h.saveSettings({ ollamaModel: "" });
    expect((await explain(3)).json()).toEqual({ text: FACT, source: "rules" });
    expect(h.wording.calls).toHaveLength(0);
  });

  it("rejects wording that brings in a move or square the facts don't mention, or says nothing", async () => {
    h.wording.say("Your bishop on a6 was loose; Qh5 was stronger.");
    expect((await explain(3)).json()).toEqual({ text: FACT, source: "rules" });
    h.wording.say("   ");
    expect((await explain(3)).json()).toEqual({ text: FACT, source: "rules" });
    h.wording.say("Careful: after 2. Ba6 your bishop on a6 just hangs to bxa6. Nf3 was the Best Move.");
    expect((await explain(3)).json().source).toBe("model");
  });

  it("accepts a square the prompt only mentions inside a move", async () => {
    h.wording.say("Nf3 was better, putting the knight on f3 instead of hanging your bishop on a6.");
    expect((await explain(3)).json().source).toBe("model");
  });

});
