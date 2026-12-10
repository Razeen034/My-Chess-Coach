import { Cpu, LayoutList, Settings as SettingsIcon, type LucideIcon } from "lucide-react";
import type { AnalysisStatus } from "../../server/analysis.ts";
import type { ToolStatus } from "../../server/tools.ts";
import { formatDuration } from "./Analysis.tsx";
import { Logo } from "./Logo.tsx";
import type { Route } from "./route.ts";

/** Whether Stockfish and Ollama are usable, as /api/status reports them. */
export type ToolStatuses = { stockfish: ToolStatus; ollama: ToolStatus };

const SECTIONS: { screen: "games" | "analysis" | "settings"; label: string; icon: LucideIcon }[] = [
  { screen: "games", label: "Games", icon: LayoutList },
  { screen: "analysis", label: "Analysis", icon: Cpu },
  { screen: "settings", label: "Settings", icon: SettingsIcon },
];

/**
 * The app's sidebar: the logo, one link per section, and a footer that always shows what background
 * analysis is doing and whether Stockfish and Ollama are ready. In a narrow window it shrinks to icons,
 * and the analysis line to a progress ring (styles.css).
 */
export function Sidebar({ screen, analysis, tools }: { screen: Route["screen"]; analysis: AnalysisStatus | null; tools: ToolStatuses | null }) {
  const current = screen === "review" ? "games" : screen;
  const summary = analysisSummary(analysis);
  return (
    <div className="sidebar">
      <nav className="sidebar-inner" aria-label="Sections">
        <a className="sidebar-brand" href="#/games">
          <span className="brand">
            <Logo />
            <span className="sidebar-text">My Chess Coach</span>
          </span>
        </a>
        <ul className="sidebar-links">
          {SECTIONS.map(({ screen: s, label, icon: Icon }) => (
            <li key={s}>
              <a href={`#/${s}`} aria-current={s === current ? "page" : undefined} title={label}>
                <Icon aria-hidden="true" />
                <span className="sidebar-text">{label}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="sidebar-footer">
          <a className="sidebar-analysis" href="#/analysis" title={summary.text}>
            <ProgressRing fraction={summary.fraction} />
            <span className="sidebar-text">{summary.text}</span>
          </a>
          <div className="tool-dots">
            <ToolDot name="Stockfish" status={tools?.stockfish} />
            <ToolDot name="Ollama" status={tools?.ollama} />
          </div>
        </div>
      </nav>
    </div>
  );
}

/** What background analysis is doing, in a few words, and how far along it is (0–1). */
export function analysisSummary(s: AnalysisStatus | null): { text: string; fraction: number } {
  if (!s) return { text: "Checking analysis…", fraction: 0 };
  const scoped = s.inScope ? s.analysedInScope / s.inScope : 1;
  if (s.error) return { text: "Analysis stopped", fraction: scoped };
  if (s.paused) return { text: `Paused · ${s.analysedInScope}/${s.inScope} analysed`, fraction: scoped };
  if (s.running && s.total > 0) {
    const fraction = s.done / s.total;
    if (s.heldForReview) return { text: "On hold while you review", fraction };
    const left = s.secondsLeft === null ? "" : ` · ${formatDuration(s.secondsLeft)} left`;
    return { text: `Analysing ${s.done}/${s.total}${left}`, fraction };
  }
  if (s.inScope === 0) return { text: "No games to analyse", fraction: 1 };
  if (s.analysedInScope === s.inScope) return { text: `All ${s.inScope} games analysed`, fraction: 1 };
  return { text: `${s.analysedInScope}/${s.inScope} games analysed`, fraction: scoped };
}

function ProgressRing({ fraction }: { fraction: number }) {
  const r = 9;
  const around = 2 * Math.PI * r;
  return (
    <svg className="progress-ring" viewBox="0 0 24 24" role="img" aria-label={`${Math.round(fraction * 100)}% analysed`}>
      <circle className="progress-ring-track" cx="12" cy="12" r={r} />
      <circle
        className="progress-ring-fill"
        cx="12"
        cy="12"
        r={r}
        strokeDasharray={around}
        strokeDashoffset={around * (1 - Math.max(0, Math.min(1, fraction)))}
      />
    </svg>
  );
}

function ToolDot({ name, status }: { name: string; status?: ToolStatus }) {
  const state = !status ? "checking" : status.ok ? "ok" : "off";
  return (
    <a href="#/settings" className={`tool-dot ${state}`} title={`${name}: ${status ? status.detail : "checking…"}`}>
      <span className="dot" aria-hidden="true" />
      <span className="sidebar-text">{name}</span>
    </a>
  );
}
