import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { fileSettingsStore } from "./settings.ts";
import { realToolChecks } from "./tools.ts";
import { openDb } from "./db.ts";
import { httpChessComClient } from "./chesscom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const settingsPath = process.env.CHESS_COACH_SETTINGS ?? `${root}settings.local.json`;
const dbPath = process.env.CHESS_COACH_DB ?? `${root}data/coach.sqlite`;
const port = Number(process.env.PORT ?? 3001);

const app = createApp({
  settings: fileSettingsStore(settingsPath),
  tools: realToolChecks,
  db: openDb(dbPath),
  chessCom: (contactEmail) => httpChessComClient({ contactEmail }),
  webDir: `${root}dist/web`,
});

// Bind to localhost only: this is a personal app, not a network service.
await app.listen({ host: "127.0.0.1", port });
console.log(`My Chess Coach running at http://localhost:${port}`);
