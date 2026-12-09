# Handoff: My Chess Coach

_Next session: implement #5 (Game Review)._

Written 2026-12-09 17:29 EST. Every claim below was true then but may have moved on. Check branches, PRs and issues (`git status`, `gh pr list`, `gh issue view 5`) before acting on any of it.

## Where things stand

- **Repo:** `/Users/razeen/Desktop/My-Chess-Coach`, which is public at https://github.com/Razeen034/My-Chess-Coach. The tracker is GitHub Issues (see `CLAUDE.md`, `docs/agents/`).
- **Done and on `master`:**
  - #2 skeleton/Settings (PR #11)
  - #3 import (PR #12)
  - game list paging, date filter and interactive rating graph (PR #13; a user request outside the spec)
  - #4 background analysis (PR #14, which landed on `master` via #15)
- Local checkout: `master`, up to date; the only local change is this handoff file (uncommitted when written). No open PRs. Open issues: #5–#10 (tickets) and #1 (spec).
- **#4's design** is in the body of issue #4 and the PR #14 description; read them.
  - The Player chooses the scope (last N games, last N days, a date range, or all). The default is 60 days, and the user currently has 30 days.
  - Two passes: depth 16 on every position, then depth 20 around suspicious moves.
  - Eight engines analyse several games side by side. A position cache and in-flight sharing avoid repeated work.
  - Time left comes from measured pace. Pause survives restarts.
- **Measured on the user's M6:** about 7.5 s per game.
  - About 50% of positions on 600-level games need the deep pass.
  - The M6 has 2 Super + 4 Performance + 6 Efficiency cores.
  - Stockfish 19, one thread: depth 16 ≈ 148 ms; depth 20 MultiPV 2 ≈ 1.7 s per position.
- **The user's app may be running** (`npm run dev`, 127.0.0.1:3001, real data in `data/coach.sqlite`).
  - `tsx watch` restarts it whenever you edit server files.
  - Don't start a second analysing server alongside it: two runs fight for the cores.
  - Read progress with `curl localhost:3001/api/analysis`.
- **Merging stacked PRs:** a stacked PR merged straight after its base landed on the base branch instead of `master` (that's what #15 fixed). Before the user merges dependent PRs, check each PR's base.

## Then: implement #5, Game Review with the core labels and Best Move

Read issue #5 (acceptance criteria), the spec in issue #1, `GLOSSARY.md` and the ADRs in `docs/adr/`. Here's what #5 can build on from #4.

**Getting each position's evaluation**
- `server/positions.ts`:
  - `gamePositions(pgn)` gives each position's `fen`, `key` (the FEN without move counters), `played` (UCI) and `terminal`.
  - `winChance(score)` is a logistic over centipawns (Lichess constant), from the side to move's view, with no rating adjustment yet. **#5 owns Expected Points**: add the rating adjustment, tune it, and keep pass 2's `SUSPICIOUS_LOSS` (0.03, in `server/analysis.ts`) consistent with it.
- `AnalysisService.cached(key, multipv, depth)` returns the deepest stored `Evaluation` (lines strongest first; score is `{cp}` or `{mate}` from the side to move).
  - The table is `position_evals`, primary key (key, multipv).
  - Use the deepest available row per position: pass 2 rows exist at depth 20 for the positions around suspicious moves.
- `expectedPointsLost(positions, evals, i)` in `analysis.ts` already computes the mover's loss for move i. Terminal positions are handled: mate = 0 for the side to move, stalemate = 0 cp.

**Game status and on-demand analysis**
- `GET /api/games` already returns `analysis: "done" | "queued" | "analysing" | "failed" | null` per game.
- A game is fully analysed only when its status is `done`. Never show partial results.
- `POST /api/analysis/game {url}` analyses one game ahead of the queue. Use it when the Player opens a game that hasn't been analysed.

**Labels and the board**
- Label cutoffs (Expected Points lost): Best 0, Excellent ≤0.02, Good 0.02–0.05, Inaccuracy 0.05–0.10, Mistake 0.10–0.20, Blunder ≥0.20. These are Chess.com's published values. Book, Miss, Great and Brilliant are #6 and #7, not #5.
- A board component is needed for stepping through moves and drawing the Best Move arrow; none is installed yet.
  - Options: `chessground` (Lichess's board, arrows built in) or `react-chessboard`.
  - It's a library choice; mention it to the user rather than deciding silently if it's not obvious.
- **Test seam:** the local server API. The harness is `server/fixtures/testApp.ts`, with `fakeEngines()` in `server/fixtures/fakeEngine.ts`.
  - Use `h.engines.scoreAfter(moves, score)` to script evaluations, and `await h.analysisIdle()` to wait for analysis.
  - The fixture games all play 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5. The test clock is 2026-12-09, so the default 60-day scope holds games 2001, 2004 and 3001.

## Conventions (beyond the previous handoff)

- **Workflow per ticket:**
  1. Branch `issue-<N>-<slug>`.
  2. Run tests, typecheck and a real smoke run.
  3. Ask before committing.
  4. Open a PR with `Closes #N`, using the `pr` skill.
- **Handoffs:** this file, `docs/handoff.md`, is overwritten by every `/handoff`. Git history keeps the old versions.
- **Settings now hold** `engineDepth` (16), `deepDepth` (20) and `engineWorkers` (8). The old `engineMsPerPosition` is gone.
- **DB migrations** are numbered in `server/db.ts`. Migration 3 added `position_evals`, `game_analysis` and `app_state`. Add new ones; never edit applied ones (the user's DB has run 1–3).
- **Charts:** follow the `dataviz` skill. The series colour is `--series` (light `#5d8a3a`, dark `#76a843`, both validated).
- **The user's preferences:**
  - They want control over how much gets analysed.
  - They want analysis "as efficient and as accurate as possible".
  - They like seeing live progress and time left.
  - Explain in plain language, with yes/no recommendations.
- **Privacy:** the user's Chess.com username and email live only in the git-ignored `settings.local.json`; never commit them. No Chrome is installed, so screenshots aren't possible: ask the user to check visuals.

## Product decisions not captured elsewhere

These come from the design grilling on 2026-12-09. `GLOSSARY.md`, ADRs 0001–0003 and issue #1 hold the rest.

**Player and scope**
- The user is the only Player: about 600 Chess.com rapid, goal 1000. Personal and local-only, on a 32 GB Apple M6.
- Desktop or mobile app later.
- **Build order:** Game Review → Training (Puzzles + Lessons) → Book Openings / Repertoire → Sparring.
- **Rapid only for now** (`time_class == "rapid"`, standard chess, any time control). Blitz and bullet come later.
- All rapid history is imported (5,261 games). Analysis covers the Player's chosen scope only; see issue #4.

**Move labels**
- Use Chess.com's 10 labels exactly, with no invented ones.
- The Expected Points formula and the Great/Brilliant/Miss rules are unpublished, so they're approximated. The user accepted small differences from Chess.com.
- Show Chess.com's `accuracies` (present on 355 of the user's games) next to ours, as the calibration check.

**Weighting:** games played near the Player's current rating count most when judging Weaknesses and openings.

**Training**
- Every Blunder, Mistake and Miss becomes a Puzzle. Inaccuracies are shown but not drilled.
- Puzzles come from both colours and use spaced repetition.
- Weaknesses come from a fixed starter list of about 6–10, detectable by rules. **The list's contents are not yet decided.**

**Openings**
- The Repertoire is learned from both sides, about 8 moves deep.
- An opening needs at least 20 games before it's judged. A slot stays fixed for 20 more games.
- In Game Review, an opening error shows the Best Move and the Repertoire move. Leaving the Repertoire line gets a note, not a label.

**Sparring:** Stockfish set about 100–200 points above the Player, reviewed after the game.

**Pages to build later**
- **Today:** sync, latest game review, Puzzles due, top Weakness Lesson.
- **Progress:** errors per game by month, Weakness counts over time. The rating graph already exists (PR #13).

**Chess.com etiquette:** one request at a time, with the contact email in the User-Agent, read from git-ignored settings.

## Facts verified by research (2026-12-09)

- **Claude Pro can't legitimately power a custom app.** Anthropic directs apps to paid API keys. Hence ADR 0002: no Claude; Stockfish plus rules plus local Ollama instead.
- **Chess.com PubAPI:**
  - `api.chess.com/pub/player/{user}/games/archives` lists the months. `.../games/{YYYY}/{MM}` returns the games.
  - Serial requests are unlimited; parallel requests can get 429. ETag gives a 304 when a month is unchanged.
- **Lichess `chess-openings` dataset** (names + lines) is CC0. It's the source for Book moves and opening names (#6).
- **Lichess Opening Explorer** requires an OAuth token. It was rejected anyway (ADR 0003).

## Suggested skills

- `pr`: for the #4 and #5 PR bodies.
- `tdd`: for #5's labelling, test-first through the API seam.
- `codebase-design`: to shape the Expected Points / move-classification module and the Game Review API before coding.
- `dataviz`: for #5's evaluation display (any eval bar or graph).
- `domain-modeling`: if label or Expected Points terms need sharpening in `GLOSSARY.md`.
- `grilling`: if the board-library or Expected Points calibration choice needs the user's decision.
