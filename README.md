# My Chess Coach

A personal chess coach that runs locally on your Mac. It learns from your Chess.com rapid games. See `GLOSSARY.md` for the vocabulary and `docs/adr/` for the design decisions.

## Prerequisites

- Node.js 24+
- Stockfish: `brew install stockfish`
- Optional, for AI-worded explanations: [Ollama](https://ollama.com) plus a model, e.g. `ollama pull qwen3:14b`

## Run

```sh
npm install
npm start        # builds the app and serves it at http://localhost:3001
npm run dev      # development: hot reload at http://localhost:5173
npm test
npm run typecheck
```

Settings are saved to `settings.local.json`, which is git-ignored so your email is never committed. To use a different file, set `CHESS_COACH_SETTINGS=/path/to/file.json`.
