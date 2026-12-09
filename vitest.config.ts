import { defineConfig } from "vitest/config";

// Separate from vite.config.ts, whose root is the browser app.
export default defineConfig({ test: { include: ["server/**/*.test.ts", "web/**/*.test.{ts,tsx}"] } });
