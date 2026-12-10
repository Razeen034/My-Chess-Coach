import type { FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import type { FieldErrors, Settings } from "../../server/settings.ts";
import type { ToolStatus, ToolStatuses } from "../../server/tools.ts";
import { toolState } from "./Sidebar.tsx";
import { THEMES, type Theme } from "./theme.ts";

type Group = "account" | "engine" | "wording";

const FIELDS: { key: keyof Settings; group: Group; label: string; hint: string; type?: string }[] = [
  { key: "chessComUsername", group: "account", label: "Chess.com username", hint: "Whose rapid games to import." },
  {
    key: "contactEmail", group: "account",
    label: "Contact email",
    hint: "Sent to Chess.com so they can reach you instead of blocking the app. Stored only on this Mac.",
    type: "email",
  },
  { key: "stockfishPath", group: "engine", label: "Stockfish path", hint: "Install with: brew install stockfish" },
  { key: "ollamaUrl", group: "wording", label: "Ollama URL", hint: "Where the local AI model is served." },
  { key: "ollamaModel", group: "wording", label: "Ollama model", hint: "e.g. qwen3:14b. Optional: without it, explanations are rule-based." },
  {
    key: "engineDepth", group: "engine",
    label: "Analysis depth (pass 1)",
    hint: "Used on every position. 16 is master strength; higher is slower.",
    type: "number",
  },
  {
    key: "deepDepth", group: "engine",
    label: "Deep-check depth (pass 2)",
    hint: "Used on suspicious moves only, comparing the two best moves.",
    type: "number",
  },
  {
    key: "engineWorkers", group: "engine",
    label: "Engines in parallel",
    hint: "One per CPU core. Leave a few cores free to keep your Mac responsive.",
    type: "number",
  },
  {
    key: "reviewThreads", group: "engine",
    label: "Game Review engine: CPU cores",
    hint: "The top-3 moves and the board you play on. Background analysis pauses while you review.",
    type: "number",
  },
  {
    key: "reviewSeconds", group: "engine",
    label: "Game Review engine: seconds per position",
    hint: "Results appear at once and keep improving up to this limit. Longer is stronger.",
    type: "number",
  },
];

/** The Settings screen's groups, in order, with the tool whose status each shows. */
const GROUPS: { group: Group; title: string; tool?: { key: keyof ToolStatuses; name: string; optional: boolean } }[] = [
  { group: "account", title: "Chess.com account" },
  { group: "engine", title: "Engine", tool: { key: "stockfish", name: "Stockfish", optional: false } },
  { group: "wording", title: "Coach wording", tool: { key: "ollama", name: "Ollama", optional: true } },
];

/**
 * Settings in titled groups, each with its tool's status beside it (Stockfish for Engine, Ollama for Coach
 * wording, with how to install it when it is off), then Appearance: the theme, kept in this browser.
 */
export function SettingsScreen({
  settings,
  errors,
  saved,
  status,
  theme,
  onChange,
  onSave,
  onRefreshStatus,
  onTheme,
}: {
  settings: Settings;
  errors: FieldErrors;
  saved: boolean;
  status: ToolStatuses | null;
  theme: Theme;
  onChange: (next: Settings) => void;
  onSave: (e: FormEvent) => void;
  onRefreshStatus: () => void;
  onTheme: (theme: Theme) => void;
}) {
  return (
    <>
      <form className="settings-form" onSubmit={onSave}>
        {GROUPS.map(({ group, title, tool }) => (
          <section key={group} className="card settings-group">
            <div className="card-head">
              <h2>{title}</h2>
              {tool && (
                <button
                  type="button"
                  className="secondary with-icon"
                  onClick={onRefreshStatus}
                  aria-label="Check Stockfish and Ollama again"
                  title="Check Stockfish and Ollama again"
                >
                  <RefreshCw aria-hidden="true" />
                  Check again
                </button>
              )}
            </div>
            {tool && <ToolRow name={tool.name} status={status?.[tool.key]} optional={tool.optional} />}
            {tool?.key === "ollama" && status && !status.ollama.ok && (
              <p className="hint install-hint">
                Optional: wording explanations in natural sentences needs Ollama running with a model set below. To set it up,
                install Ollama from ollama.com, run <code>ollama pull qwen3:14b</code>, and enter <code>qwen3:14b</code> as the model.
                Until then, explanations use the built-in sentences.
              </p>
            )}
            {FIELDS.filter((f) => f.group === group).map(({ key, label, hint, type }) => (
              <label key={key} className="field">
                <span className="label">{label}</span>
                <input
                  type={type ?? "text"}
                  value={settings[key]}
                  aria-invalid={Boolean(errors[key])}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      [key]: type === "number" ? e.target.valueAsNumber : e.target.value,
                    })
                  }
                />
                {errors[key] ? <span className="error">{errors[key]}</span> : <span className="hint">{hint}</span>}
              </label>
            ))}
          </section>
        ))}
        <div className="actions settings-actions">
          <button type="submit">Save</button>
          {saved ? <span className="ok">Saved.</span> : <span className="hint">Saves the settings above. The theme below applies at once.</span>}
        </div>
      </form>

      <section className="card settings-group">
        <h2>Appearance</h2>
        <div className="field">
          <span className="label" id="theme-label">
            Theme
          </span>
          <div className="segmented" role="group" aria-labelledby="theme-label">
            {THEMES.map((t) => (
              <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => onTheme(t.value)}>
                {t.label}
              </button>
            ))}
          </div>
          <span className="hint">System follows your Mac's light or dark setting. Kept in this browser.</span>
        </div>
      </section>
    </>
  );
}

/** A tool's status, with the same dot as the sidebar's (toolState). */
function ToolRow({ name, status, optional }: { name: string; status?: ToolStatus; optional: boolean }) {
  const state = toolState(status, optional);
  return (
    <div className="tool">
      <span className={`dot ${state}`} aria-hidden />
      <strong>{name}</strong>
      <span className="detail">{status ? status.detail : "Checking…"}</span>
    </div>
  );
}
