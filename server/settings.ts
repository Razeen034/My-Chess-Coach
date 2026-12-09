import { readFile, writeFile, rename } from "node:fs/promises";

/** The Player's local configuration. Lives in a git-ignored file; never committed. */
export type Settings = {
  chessComUsername: string;
  contactEmail: string;
  stockfishPath: string;
  ollamaUrl: string;
  ollamaModel: string;
  /** Pass 1 search depth, used on every position. */
  engineDepth: number;
  /** Pass 2 search depth, used on suspicious moves. */
  deepDepth: number;
  /** Stockfish processes run in parallel. */
  engineWorkers: number;
  /** Game Review's engine: CPU threads, and the most seconds it searches each position. */
  reviewThreads: number;
  reviewSeconds: number;
};

export const DEFAULT_SETTINGS: Settings = {
  chessComUsername: "",
  contactEmail: "",
  stockfishPath: "/opt/homebrew/bin/stockfish",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "",
  engineDepth: 16,
  deepDepth: 20,
  engineWorkers: 8,
  reviewThreads: 10,
  reviewSeconds: 10,
};

export type FieldErrors = Partial<Record<keyof Settings, string>>;

export type ValidationResult =
  | { ok: true; settings: Settings }
  | { ok: false; errors: FieldErrors };

const USERNAME = /^[A-Za-z0-9_-]{3,25}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates untrusted input (e.g. a request body) into Settings. Empty username/email are allowed: setup can be partial. */
export function validateSettings(input: unknown): ValidationResult {
  if (typeof input !== "object" || input === null) {
    return { ok: false, errors: {} };
  }
  const raw = { ...DEFAULT_SETTINGS, ...(input as Record<string, unknown>) };
  const errors: FieldErrors = {};

  const num = (key: keyof Settings): number => (typeof raw[key] === "number" ? (raw[key] as number) : NaN);
  const str = (key: keyof Settings): string => {
    const v = raw[key];
    if (typeof v !== "string") {
      errors[key] = "Must be text.";
      return "";
    }
    return v.trim();
  };

  const settings: Settings = {
    chessComUsername: str("chessComUsername"),
    contactEmail: str("contactEmail"),
    stockfishPath: str("stockfishPath"),
    ollamaUrl: str("ollamaUrl"),
    ollamaModel: str("ollamaModel"),
    engineDepth: num("engineDepth"),
    deepDepth: num("deepDepth"),
    engineWorkers: num("engineWorkers"),
    reviewThreads: num("reviewThreads"),
    reviewSeconds: num("reviewSeconds"),
  };

  if (settings.chessComUsername && !USERNAME.test(settings.chessComUsername)) {
    errors.chessComUsername = "3–25 letters, digits, '_' or '-'.";
  }
  if (settings.contactEmail && !EMAIL.test(settings.contactEmail)) {
    errors.contactEmail = "Not a valid email address.";
  }
  if (!errors.stockfishPath && !settings.stockfishPath) {
    errors.stockfishPath = "Required.";
  }
  if (!errors.ollamaUrl && !isHttpUrl(settings.ollamaUrl)) {
    errors.ollamaUrl = "Must be an http(s) URL.";
  }
  const intIn = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!intIn(settings.engineDepth, 6, 30)) errors.engineDepth = "Whole number, 6–30.";
  if (!intIn(settings.deepDepth, 6, 40)) errors.deepDepth = "Whole number, 6–40.";
  else if (!errors.engineDepth && settings.deepDepth < settings.engineDepth) {
    errors.deepDepth = "Must be at least the pass 1 depth.";
  }
  if (!intIn(settings.engineWorkers, 1, 64)) errors.engineWorkers = "Whole number, 1–64.";
  if (!intIn(settings.reviewThreads, 1, 64)) errors.reviewThreads = "Whole number, 1–64.";
  if (!intIn(settings.reviewSeconds, 1, 120)) errors.reviewSeconds = "Whole number of seconds, 1–120.";

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, settings };
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export type SettingsStore = {
  load(): Promise<Settings>;
  save(settings: Settings): Promise<void>;
};

/** Stores Settings as JSON at `path`. A missing file means defaults. */
export function fileSettingsStore(path: string): SettingsStore {
  return {
    async load() {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_SETTINGS };
        throw err;
      }
      const parsed = JSON.parse(text) as Partial<Settings>;
      const result = validateSettings(parsed);
      // A hand-edited file with bad values is still returned (over defaults) so the Player can fix it in the form.
      return result.ok ? result.settings : { ...DEFAULT_SETTINGS, ...parsed };
    },
    async save(settings) {
      const tmp = `${path}.tmp`;
      await writeFile(tmp, JSON.stringify(settings, null, 2) + "\n", "utf8");
      await rename(tmp, path);
    },
  };
}
