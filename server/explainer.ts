import { createHash } from "node:crypto";
import type { Db } from "./db.ts";
import type { ReviewedMove } from "./review.ts";

/**
 * Asks a local language model to word a prompt. Throws when the model is unreachable or fails; gives up
 * when `signal` aborts.
 */
export type WordingModel = (req: { prompt: string; model: string; url: string; signal: AbortSignal }) => Promise<string>;

/**
 * The real wording model: Ollama's /api/generate, one answer, not streamed. Thinking is turned off (it
 * only slows down a rewording task); a model that doesn't support the switch is asked again without it,
 * and any thinking a model emits anyway is dropped.
 */
export const ollamaWording: WordingModel = async ({ prompt, model, url, signal }) => {
  const generate = async (extra: Record<string, unknown>) => {
    const res = await fetch(new URL("/api/generate", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.3 }, ...extra }),
      signal,
    });
    const body = (await res.json().catch(() => ({}))) as { response?: string; error?: string };
    return { ok: res.ok, status: res.status, ...body };
  };
  let answer = await generate({ think: false });
  if (!answer.ok && /think/i.test(answer.error ?? "")) answer = await generate({});
  if (!answer.ok) throw new Error(answer.error ?? `Ollama answered HTTP ${answer.status}`);
  return (answer.response ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
};

/** What Game Review shows for one of the Player's errors: the model's wording, or the rule-based sentences. */
export type Explanation = { text: string; source: "model" | "rules" };

/** One of the Player's errors, with the Reason the rules found for it. */
export type ErrorMove = ReviewedMove & { reason: NonNullable<ReviewedMove["reason"]>; bestMove: NonNullable<ReviewedMove["bestMove"]> };

export type ExplainerDeps = {
  db: Db;
  wording: WordingModel;
  /** How long to wait for the model before showing the rule-based sentences. */
  timeoutMs: number;
};

/**
 * Words the Reason for one of the Player's errors (ADR 0002). The model is given only the facts the
 * rules found, and the Best Move; Stockfish and the rules stay the only judge of what is true. Wording
 * that names a move or square the prompt doesn't is thrown away. When no model is set, or it errors,
 * takes too long or is thrown away, the rule-based sentences are shown instead, and the model is asked
 * again the next time.
 */
export async function explain(
  deps: ExplainerDeps,
  move: ErrorMove,
  /** Ollama's address and model name from Settings, and the Player's rating for the prompt. */
  options: { url: string; model: string; playerRating: number },
): Promise<Explanation> {
  const rules: Explanation = { text: move.reason.facts.map((f) => f.text).join(" "), source: "rules" };
  if (!options.model) return rules;
  const prompt = explanationPrompt(move, options.playerRating);
  const key = createHash("sha256").update(`${options.model}\n${prompt}`).digest("hex");
  const cached = deps.db.prepare("SELECT text FROM explanations WHERE key = ?").get(key) as { text: string } | undefined;
  if (cached) return { text: cached.text, source: "model" };

  let text: string;
  try {
    const signal = AbortSignal.timeout(deps.timeoutMs);
    text = (await deps.wording({ prompt, model: options.model, url: options.url, signal })).trim();
  } catch {
    return rules;
  }
  if (!text || !onlyKnownChess(text, prompt)) return rules;
  deps.db
    .prepare("INSERT INTO explanations (key, text, created_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING")
    .run(key, text, Date.now());
  return { text, source: "model" };
}

/** The prompt: the move, its label, the Best Move and the facts, and an instruction to only reword them. */
function explanationPrompt(move: ErrorMove, playerRating: number): string {
  const number = `${move.moveNumber}${move.colour === "white" ? "." : "..."}`;
  return [
    `You are a friendly chess coach. Rewrite the facts below as one or two short coaching sentences for a chess player rated about ${playerRating}, speaking to them as "you".`,
    "Use only these facts. Don't mention any move, square or piece that isn't in them, and don't judge the position or suggest other moves yourself.",
    "Reply with the sentences only.",
    "",
    `Move played: ${number} ${move.san} (${move.label})`,
    `Best Move: ${move.bestMove.san}`,
    "Facts:",
    ...move.reason.facts.map((f) => `- ${f.text}`),
  ].join("\n");
}

/** Moves in SAN and bare squares: "Nxe5+", "O-O", "a6". */
const CHESS_TOKEN = /\b(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)(?=[+#]?(?:\W|$))/g;

/** Whether every move and square in `text` also appears in `prompt`, counting the squares inside its moves. */
function onlyKnownChess(text: string, prompt: string): boolean {
  const tokens = prompt.match(CHESS_TOKEN) ?? [];
  const known = new Set([...tokens, ...tokens.flatMap((t) => t.match(/[a-h][1-8]/g) ?? [])]);
  return (text.match(CHESS_TOKEN) ?? []).every((t) => known.has(t));
}
