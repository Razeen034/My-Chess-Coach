import { spawn } from "node:child_process";

/** Whether an outside tool the coach depends on is usable right now. */
export type ToolStatus = { ok: boolean; detail: string };

/** Both tools' status, as GET /api/status returns it. */
export type ToolStatuses = { stockfish: ToolStatus; ollama: ToolStatus };

export type ToolChecks = {
  stockfish(path: string): Promise<ToolStatus>;
  ollama(url: string, model: string): Promise<ToolStatus>;
};

/** Starts the engine, sends `uci` and waits for `uciok`. */
export function checkStockfish(path: string, timeoutMs = 3000): Promise<ToolStatus> {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const finish = (status: ToolStatus) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(status);
    };

    const child = spawn(path, [], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(
      () => finish({ ok: false, detail: `No UCI response from ${path} within ${timeoutMs} ms.` }),
      timeoutMs,
    );

    child.on("error", (err: NodeJS.ErrnoException) =>
      finish({
        ok: false,
        detail: err.code === "ENOENT" ? `Stockfish not found at ${path}.` : `Could not start ${path}: ${err.message}`,
      }),
    );
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      if (/^uciok\s*$/m.test(out)) {
        const name = out.match(/^id name (.+)$/m)?.[1]?.trim();
        finish({ ok: true, detail: name ? `${name} is ready.` : "Engine is ready." });
      }
    });
    child.stdin.on("error", () => {}); // the child may exit before reading
    child.stdin.write("uci\n");
  });
}

/** Asks Ollama for its installed models and checks the configured one is among them. */
export async function checkOllama(url: string, model: string, timeoutMs = 3000): Promise<ToolStatus> {
  let res: Response;
  try {
    res = await fetch(new URL("/api/tags", url), { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { ok: false, detail: `Ollama is not reachable at ${url}. The coach will use rule-based explanations.` };
  }
  if (!res.ok) return { ok: false, detail: `Ollama at ${url} answered HTTP ${res.status}.` };

  const body = (await res.json().catch(() => ({}))) as { models?: { name?: string }[] };
  const names = (body.models ?? []).map((m) => m.name ?? "");
  if (!model) return { ok: false, detail: "Ollama is running, but no model is set." };
  const found = names.some((n) => n === model || n === `${model}:latest`);
  return found
    ? { ok: true, detail: `Ollama is running with ${model}.` }
    : { ok: false, detail: `Ollama is running, but model "${model}" is not installed (try: ollama pull ${model}).` };
}

export const realToolChecks: ToolChecks = { stockfish: checkStockfish, ollama: checkOllama };
