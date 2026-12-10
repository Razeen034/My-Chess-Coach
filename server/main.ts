import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { fileSettingsStore } from "./settings.ts";
import { realToolChecks } from "./tools.ts";
import { openDb } from "./db.ts";
import { httpChessComClient } from "./chesscom.ts";
import { stockfishEngine } from "./engine.ts";
import { stockfishLive } from "./live.ts";
import { ollamaWording } from "./explainer.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const settingsPath = process.env.CHESS_COACH_SETTINGS ?? `${root}settings.local.json`;
const dbPath = process.env.CHESS_COACH_DB ?? `${root}data/coach.sqlite`;
const port = Number(process.env.PORT ?? 3001);

const app = createApp({
  settings: fileSettingsStore(settingsPath),
  tools: realToolChecks,
  db: openDb(dbPath),
  chessCom: (contactEmail) => httpChessComClient({ contactEmail }),
  engines: (config) => stockfishEngine(config.stockfishPath),
  liveSearchers: (path) => stockfishLive(path),
  wording: ollamaWording,
  webDir: `${root}dist/web`,
});

// Bind to localhost only: this is a personal app, not a network service.
await app.listen({ host: "127.0.0.1", port });
// Stop engines cleanly on Ctrl+C.
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => void app.close().then(() => process.exit(0)));
}
console.log(`My Chess Coach running at http://localhost:${port}`);
