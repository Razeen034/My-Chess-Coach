import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { FieldErrors, Settings } from "../../server/settings.ts";
import type { ToolStatus } from "../../server/tools.ts";
import { Analysis } from "./Analysis.tsx";
import { useAnalysisStatus } from "./analysisStatus.ts";
import { Games } from "./Games.tsx";
import { GameReview } from "./GameReview.tsx";
import { useRoute } from "./route.ts";
import { Sidebar, type ToolStatuses } from "./Sidebar.tsx";

type Status = ToolStatuses;

const FIELDS: { key: keyof Settings; label: string; hint: string; type?: string }[] = [
  { key: "chessComUsername", label: "Chess.com username", hint: "Whose rapid games to import." },
  {
    key: "contactEmail",
    label: "Contact email",
    hint: "Sent to Chess.com so they can reach you instead of blocking the app. Stored only on this Mac.",
    type: "email",
  },
  { key: "stockfishPath", label: "Stockfish path", hint: "Install with: brew install stockfish" },
  { key: "ollamaUrl", label: "Ollama URL", hint: "Where the local AI model is served." },
  { key: "ollamaModel", label: "Ollama model", hint: "e.g. qwen3:14b. Optional: without it, explanations are rule-based." },
  {
    key: "engineDepth",
    label: "Analysis depth (pass 1)",
    hint: "Used on every position. 16 is master strength; higher is slower.",
    type: "number",
  },
  {
    key: "deepDepth",
    label: "Deep-check depth (pass 2)",
    hint: "Used on suspicious moves only, comparing the two best moves.",
    type: "number",
  },
  {
    key: "engineWorkers",
    label: "Engines in parallel",
    hint: "One per CPU core. Leave a few cores free to keep your Mac responsive.",
    type: "number",
  },
  {
    key: "reviewThreads",
    label: "Game Review engine: CPU cores",
    hint: "The top-3 moves and the board you play on. Background analysis pauses while you review.",
    type: "number",
  },
  {
    key: "reviewSeconds",
    label: "Game Review engine: seconds per position",
    hint: "Results appear at once and keep improving up to this limit. Longer is stronger.",
    type: "number",
  },
];

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The username as last saved (not as currently typed), and a counter bumped on every save.
  const [savedUsername, setSavedUsername] = useState("");
  const [savedVersion, setSavedVersion] = useState(0);
  const { route, go, replace, back } = useRoute();
  const analysis = useAnalysisStatus();

  const refreshStatus = useCallback(async () => {
    setStatus(null);
    const res = await fetch("/api/status");
    setStatus(await res.json());
  }, []);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s: Settings) => {
        setSettings(s);
        setSavedUsername(s.chessComUsername);
      })
      .catch(() => setLoadError("Can't reach the local server. Is it running?"));
    refreshStatus().catch(() => {});
  }, [refreshStatus]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaved(false);
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(settings),
    });
    const body = await res.json();
    if (res.ok) {
      setSettings(body);
      setErrors({});
      setSaved(true);
      setSavedUsername(body.chessComUsername);
      setSavedVersion((v) => v + 1);
      refreshStatus();
    } else {
      setErrors(body.errors ?? {});
    }
  }

  // Keeps the review's move in the address as the Player steps through it, without adding history entries.
  const reviewUrl = route.screen === "review" ? route.url : null;
  const onPlyChange = useCallback(
    (ply: number) => {
      if (reviewUrl) replace({ screen: "review", url: reviewUrl, ply });
    },
    [reviewUrl, replace],
  );

  // A new screen starts at its top, with keyboard focus moved to it (not on first load).
  const firstScreen = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (firstScreen.current) {
      firstScreen.current = false;
      return;
    }
    const screen = document.querySelector<HTMLElement>(".screen > main:not([hidden])");
    if (screen) {
      screen.tabIndex = -1;
      screen.focus({ preventScroll: true });
    }
  }, [route.screen, reviewUrl]);

  if (loadError) return <main className="page"><p className="error">{loadError}</p></main>;
  if (!settings) return <main className="page"><p>Loading…</p></main>;

  return (
    <div className="shell">
      <Sidebar screen={route.screen} analysis={analysis} tools={status} />
      <div className="screen">
        {/* Games stays mounted when hidden, so its filters and page survive a visit elsewhere. */}
        <main className="page wide" hidden={route.screen !== "games"}>
          <h1 className="visually-hidden">Games</h1>
          <Games
            username={savedUsername}
            version={savedVersion}
            visible={route.screen === "games"}
            onReview={(url) => go({ screen: "review", url, ply: 0 })}
          />
        </main>
        {route.screen === "analysis" && (
          <main className="page">
            <h1 className="visually-hidden">Analysis</h1>
            <Analysis enabled={!!savedUsername} />
          </main>
        )}
        {route.screen === "review" && (
          <GameReview
            key={route.url}
            url={route.url}
            initialPly={route.ply}
            onPlyChange={onPlyChange}
            onBack={() => back({ screen: "games" })}
          />
        )}
        {route.screen === "settings" && (
          <main className="page">
            <h1 className="visually-hidden">Settings</h1>
            <SettingsScreen
              settings={settings}
              errors={errors}
              saved={saved}
              status={status}
              onChange={(next) => {
                setSaved(false);
                setSettings(next);
              }}
              onSave={save}
              onRefreshStatus={refreshStatus}
            />
          </main>
        )}
      </div>
    </div>
  );
}

/** Settings and the tool status, as they were on the old single page (restyled in a later ticket). */
function SettingsScreen({
  settings,
  errors,
  saved,
  status,
  onChange,
  onSave,
  onRefreshStatus,
}: {
  settings: Settings;
  errors: FieldErrors;
  saved: boolean;
  status: Status | null;
  onChange: (next: Settings) => void;
  onSave: (e: FormEvent) => void;
  onRefreshStatus: () => void;
}) {
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Status</h2>
          <button type="button" className="secondary" onClick={onRefreshStatus}>Check again</button>
        </div>
        <ToolRow name="Stockfish" status={status?.stockfish} />
        <ToolRow name="Ollama" status={status?.ollama} />
      </section>

      <form className="card" onSubmit={onSave}>
        <h2>Settings</h2>
        {FIELDS.map(({ key, label, hint, type }) => (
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
        <div className="actions">
          <button type="submit">Save</button>
          {saved && <span className="ok">Saved.</span>}
        </div>
      </form>
    </>
  );
}

function ToolRow({ name, status }: { name: string; status?: ToolStatus }) {
  const state = !status ? "checking" : status.ok ? "ok" : "missing";
  return (
    <div className="tool">
      <span className={`dot ${state}`} aria-hidden />
      <strong>{name}</strong>
      <span className="detail">{status ? status.detail : "Checking…"}</span>
    </div>
  );
}
