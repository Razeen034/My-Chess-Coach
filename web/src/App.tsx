import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { FieldErrors, Settings } from "../../server/settings.ts";
import type { ToolStatus } from "../../server/tools.ts";
import { Games } from "./Games.tsx";
import { Logo } from "./Logo.tsx";
import { GameReview } from "./GameReview.tsx";

type Status = { stockfish: ToolStatus; ollama: ToolStatus };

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
  // The game open in Game Review, if any. The main page stays mounted (hidden) so its filters and page survive.
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);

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

  if (loadError) return <main className="page"><p className="error">{loadError}</p></main>;
  if (!settings) return <main className="page"><p>Loading…</p></main>;

  const openReview = (url: string) => {
    setReviewUrl(url);
    window.scrollTo(0, 0);
  };

  return (
    <>
    {reviewUrl && <GameReview url={reviewUrl} onBack={() => setReviewUrl(null)} />}
    <main className="page" hidden={reviewUrl !== null}>
      <h1 className="brand">
        <Logo />
        My Chess Coach
      </h1>

      <Games username={savedUsername} version={savedVersion} onReview={openReview} />

      <section className="card">
        <div className="card-head">
          <h2>Status</h2>
          <button type="button" className="secondary" onClick={refreshStatus}>Check again</button>
        </div>
        <ToolRow name="Stockfish" status={status?.stockfish} />
        <ToolRow name="Ollama" status={status?.ollama} />
      </section>

      <form className="card" onSubmit={save}>
        <h2>Settings</h2>
        {FIELDS.map(({ key, label, hint, type }) => (
          <label key={key} className="field">
            <span className="label">{label}</span>
            <input
              type={type ?? "text"}
              value={settings[key]}
              aria-invalid={Boolean(errors[key])}
              onChange={(e) => {
                setSaved(false);
                setSettings({
                  ...settings,
                  [key]: type === "number" ? e.target.valueAsNumber : e.target.value,
                });
              }}
            />
            {errors[key] ? <span className="error">{errors[key]}</span> : <span className="hint">{hint}</span>}
          </label>
        ))}
        <div className="actions">
          <button type="submit">Save</button>
          {saved && <span className="ok">Saved.</span>}
        </div>
      </form>
    </main>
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
