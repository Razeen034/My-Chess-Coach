import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { SettingsScreen } from "./Settings.tsx";
import type { Settings } from "../../server/settings.ts";

const settings: Settings = {
  chessComUsername: "test_pawn",
  contactEmail: "player@example.com",
  stockfishPath: "/usr/local/bin/stockfish",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "",
  engineDepth: 16,
  deepDepth: 20,
  engineWorkers: 8,
  reviewThreads: 4,
  reviewSeconds: 10,
};
const status = {
  stockfish: { ok: true, detail: "Stockfish 19 is ready." },
  ollama: { ok: false, detail: "Ollama is not reachable at http://localhost:11434." },
};
const noop = () => {};
const render = (over: Partial<Parameters<typeof SettingsScreen>[0]> = {}) =>
  renderToString(
    <SettingsScreen
      settings={settings}
      errors={{}}
      saved={false}
      status={status}
      theme="system"
      onChange={noop}
      onSave={noop}
      onRefreshStatus={noop}
      onTheme={noop}
      {...over}
    />,
  ).replaceAll("<!-- -->", "");

/** The HTML of the section headed `title`. */
const section = (html: string, title: string) => {
  const start = html.indexOf(`<h2>${title}</h2>`);
  expect(start).toBeGreaterThan(-1);
  const end = html.indexOf("</section>", start);
  return html.slice(start, end);
};

describe("Settings screen", () => {
  it("groups the settings: Chess.com account, Engine, Coach wording, Appearance", () => {
    const html = render();
    const order = ["Chess.com account", "Engine", "Coach wording", "Appearance"].map((t) => html.indexOf(`<h2>${t}</h2>`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(section(html, "Chess.com account")).toContain("Contact email");
    expect(section(html, "Engine")).toContain("Engines in parallel");
    expect(section(html, "Coach wording")).toContain("Ollama model");
  });

  it("shows each tool's status in its own group", () => {
    const html = render();
    expect(section(html, "Engine")).toMatch(/class="dot ok"[\s\S]*Stockfish 19 is ready\./);
    // Ollama is optional: off is a grey ring, as in the sidebar, not a red error like a missing Stockfish.
    expect(section(html, "Coach wording")).toMatch(/class="dot off"[\s\S]*Ollama is not reachable/);
    const noStockfish = render({ status: { ...status, stockfish: { ok: false, detail: "Stockfish not found." } } });
    expect(section(noStockfish, "Engine")).toMatch(/class="dot missing"/);
  });

  it("says what the coach's wording needs when Ollama is off, and nothing when it's running", () => {
    expect(section(render(), "Coach wording")).toContain("ollama pull qwen3:14b");
    // Running but without a model set: the hint must still be true, so it doesn't just say "install".
    const noModel = render({ status: { ...status, ollama: { ok: false, detail: "Ollama is running, but no model is set." } } });
    expect(section(noModel, "Coach wording")).toMatch(/needs Ollama running with a model set below/);
    const running = render({ status: { ...status, ollama: { ok: true, detail: "Ollama is running with qwen3:14b." } } });
    expect(section(running, "Coach wording")).not.toContain("ollama pull");
  });

  it("names what each Check again button checks", () => {
    expect(render().match(/aria-label="Check Stockfish and Ollama again"/g)).toHaveLength(2);
  });

  it("says that Save saves the settings above it, not the theme", () => {
    expect(render()).toContain("Saves the settings above. The theme below applies at once.");
  });

  it("offers the theme as System, Light or Dark, the current one pressed, labelled by its heading", () => {
    const html = section(render({ theme: "dark" }), "Appearance");
    expect(html).toMatch(/<span class="label" id="theme-label">Theme<\/span><div class="segmented" role="group" aria-labelledby="theme-label">/);
    for (const label of ["System", "Light", "Dark"]) expect(html).toContain(`>${label}</button>`);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Dark<\/button>/);
  });

  it("shows a validation error beside its field", () => {
    const html = render({ errors: { engineDepth: "Must be between 1 and 40." } });
    expect(section(html, "Engine")).toMatch(/Analysis depth \(pass 1\)[\s\S]*Must be between 1 and 40\./);
  });
});
