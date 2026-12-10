import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { applyColorTokens } from "./colors.ts";
import { applyTheme, loadTheme } from "./theme.ts";
import "./styles.css";

applyColorTokens();
applyTheme(loadTheme()); // before the first paint, so a forced theme never flashes the other one

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
