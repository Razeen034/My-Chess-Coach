import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { fileSettingsStore } from "./settings.ts";
import { realToolChecks } from "./tools.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const settingsPath = process.env.CHESS_COACH_SETTINGS ?? `${root}settings.local.json`;
const port = Number(process.env.PORT ?? 3001);

const app = createApp({
  settings: fileSettingsStore(settingsPath),
  tools: realToolChecks,
  webDir: `${root}dist/web`,
});

// Bind to localhost only: this is a personal app, not a network service.
await app.listen({ host: "127.0.0.1", port });
console.log(`My Chess Coach running at http://localhost:${port}`);
