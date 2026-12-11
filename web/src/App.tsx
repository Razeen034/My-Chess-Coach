import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { FieldErrors, Settings } from "../../server/settings.ts";
import { Analysis } from "./Analysis.tsx";
import { useAnalysisStatus } from "./analysisStatus.ts";
import { Games } from "./Games.tsx";
import { GameReview } from "./GameReview.tsx";
import { useRoute } from "./route.ts";
import { SettingsScreen } from "./Settings.tsx";
import { Training } from "./Training.tsx";
import type { ToolStatuses } from "../../server/tools.ts";
import { Sidebar } from "./Sidebar.tsx";
import { chooseTheme, loadTheme, type Theme } from "./theme.ts";

type Status = ToolStatuses;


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
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const pickTheme = (next: Theme) => {
    chooseTheme(next);
    setTheme(next);
  };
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
        {route.screen === "training" && (
          <main className="page">
            <h1 className="visually-hidden">Training</h1>
            <Training />
          </main>
        )}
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
              theme={theme}
              onTheme={pickTheme}
            />
          </main>
        )}
      </div>
    </div>
  );
}
