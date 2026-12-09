# Local server with native Stockfish, not in-browser analysis

The app is a personal, local-only web app: a TypeScript browser front end plus a small TypeScript server on the Player's Mac. The server runs the native Stockfish binary, calls Chess.com and the local LLM, and stores everything in SQLite. We chose this because analysing months of games is heavy work: native Stockfish is much faster than the WASM build, and a server keeps analysing after the browser tab closes.

## Considered Options

- **Stockfish WASM in the browser, no server**: simpler, but slower, and analysis stops whenever the tab closes.
- **Desktop or mobile app first**: deferred. The board, engine and domain logic should carry over when one is built later.
