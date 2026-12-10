# Handoff: My Chess Coach

_Next session: ask the user which ticket is next. The options are #8 (rule-based reasons) and #10 (summary, accuracy, evaluation graph and calibration)._

Written 2026-12-09 19:53 EST. Every claim below was true then but may have moved on. Check branches, PRs and issues (`git status`, `gh pr list`, `gh issue list`) before acting on any of it.

## Where things stand

- **Repo:** `/Users/razeen/Desktop/My-Chess-Coach`, public at https://github.com/Razeen034/My-Chess-Coach. The tracker is GitHub Issues (see `CLAUDE.md`, `docs/agents/`).
- **Local checkout:** still on `issue-7-miss-great-brilliant`, which is merged. Switch to `master` and pull first. No open PRs.
- **Done on `master`:**
  - #2 skeleton/Settings
  - #3 import
  - PR #13: paging, date filter, rating graph
  - #4 background analysis
  - #5 Game Review (PR #16)
  - #6 Book moves (PR #17)
  - #7 Miss, Great, Brilliant, and Book as a label (PR #18)
- **Open:** #8 rule-based reasons, #9 Ollama wording, #10 summary/accuracy/eval graph, plus spec #1.
- **The user's app may be running** (`npm run dev`, `tsx watch`, 127.0.0.1:3001 and Vite on 5173, real data in `data/coach.sqlite`).
  - It reloads on edits; never start a second analysing server alongside it.
  - Check it through `curl localhost:3001/api/...`.

## What #5–#7 built beyond their tickets

All of this was user-requested. PRs #16, #17 and #18 have the details; this lists what to keep in mind.

**Game Review board**
- It shows a **decision point**: `ply` moves played. The detail panel shows the move played next (so move 1 is at position 0).
- **Two arrows:** the move played, in its label's colour, and the engine's best move in blue.
- **"Next error"** stops before each of the Player's Inaccuracies, Mistakes, Misses and Blunders.
- **The summary** is a table of both players' counts, in Chess.com's order.

**Labels**
- **All ten of Chess.com's labels.** Book replaces the quality label everywhere, as on Chess.com: move list, detail panel, arrow and summary. Book moves are never errors.
- **Where the rules live:** `server/classify.ts` (`finalLabel`, `SPECIAL_LABEL_RULES`), `server/sacrifice.ts` and `server/review.ts`.
- **Symbols:** Excellent is 👍 and Great is "!", as on Chess.com.
- **Colours:** in `web/src/colors.ts`, validated with the `dataviz` validator in light and dark.
  - Brilliant teal `#15b6a9`, Great lavender `#a48af2`, Miss plum `#9d538a`, Book arrow near-black `#2f2e2b`.
  - Good moves share one green; errors step from yellow to orange to dark red; the engine is blue.
- **Old colour weakness, not fixed:** Mistake's orange vs the good-move green is ΔE 2.9 for red-blind viewers, and arrows have no symbol to tell them apart. Worth raising with the user.

**Displays**
- **Evaluation bar and win %:** plain engine win % with no rating (Lichess curve), as the user chose.
- **Labels:** use rating-scaled Expected Points.

**Game Review engine** (`server/live.ts`, `server/liveService.ts`, `GET /api/live?fen` over SSE)
- One Stockfish with MultiPV 3, `reviewThreads` (10) for up to `reviewSeconds` (10). Results stream as the search deepens.
- Finished results are saved in `position_evals`. It pauses background analysis for 60 s.

**Book data:** `server/data/openings/` (Lichess CC0). Once a game leaves theory, it never counts as Book again.

## Decisions made during #7

- **No extra engine work for Great, and no re-queueing of analysed games.** The user said to "keep everything same".
  - So "only good move" Greats fire only where a second line is already stored: deep checks around errors, and positions opened in Game Review.
  - Opening a position can therefore turn a Best into a Great. The user knows this.
- **The rules were tuned against Chess.com's review of one real game.** They differ from #7's ticket text (PR #18 explains):
  - Miss is any error right after the opponent's Mistake or Blunder.
  - Great is never a plain recapture.
- **Brilliant:** piece sacrifices only, at least 2 pawns net.
- **Comparison game:** the user wants it to match Chess.com exactly for both players.
  - **Which game:** the Player's 14-move loss as White on 2026-12-09, Caro-Kann. Find it in `imported_games`.
  - **Current state:** 26 of 28 moves match.
  - **Remaining gap 1:** one of the Player's moves 4.e5, 5.d4 or 9.Nf3 is an Inaccuracy on Chess.com. All three are our engine's top move, or within 0.01, even at depth 26, so it's an engine difference.
  - **Remaining gap 2:** the opponent's 10...f6 loses 0.088 (Chess.com probably says Mistake). Steepening the curve to cross 0.10 would break a matching Good.
  - **What would close them:** the user was asked to paste Chess.com's per-move labels. If they do, diff them before tuning, and don't overfit to one game.
- **Measured:** about 1 Miss and 0.5 Great per game for the Player across 164 games. Brilliant appears once in total, possibly too strict.
- **Measured:** a MultiPV 2 search costs 2.6× a single line at depth 16 (520 vs 200 ms per position). The Player plays the engine's top move 36.5% of the time.

## Next: #8 or #10

Ask the user which comes first.
- **#10** covers accuracy for both players. Chess.com showed White 44.4 and Black 43.9 on the comparison game, and the user asked to see accuracy.
- **#10 also covers calibration.** Compare our numbers with Chess.com's `accuracies` (present on 355 games), tune `EXPECTED_POINTS_MODEL` and `SPECIAL_LABEL_RULES`, and revisit the two remaining mismatches above.
- **#8** (rule-based reasons) is blocked only by #7, which is now done.

## Conventions

- **Workflow per ticket:**
  1. Branch `issue-<N>-<slug>`.
  2. Write tests first, through the API, with the scripted engine. `server/fixtures/fakeEngine.ts` has `scoreAfter`, `bestMoveAfter` and `runnerUpAfter`. The test harness's `withoutBook()` lets the fixture line (all theory) get quality labels.
  3. Run tests, typecheck and a real smoke run on the user's running app.
  4. Ask before committing.
  5. Open a PR with `Closes #N`, using the `pr` skill.
- **Handoffs:** this file is overwritten by every `/handoff`. Git history keeps the old versions.
- **No Prettier in this project.** Don't run `npx prettier`; it reformats files to its own defaults.
- **Verify what's committed:** `.gitignore`'s `/data/` is anchored to the root. After adding data files, test a clean `git archive HEAD`.
- **Settings:** `engineDepth` 16, `deepDepth` 20, `engineWorkers` 8, `reviewThreads` 10, `reviewSeconds` 10.
- **DB migrations** are numbered in `server/db.ts`; the user's DB has run 1–3. Never edit an applied migration. #7 added none.
- **Stacked PRs:** check a dependent PR's base before the user merges.
- **The user's preferences:**
  - Strongest analysis even if slower, and control over how much is analysed.
  - Live progress.
  - Plain-language explanations, recommendations they can answer yes or no.
  - Consistency with Chess.com's categorisation.
- **Privacy:** the repo is public.
  - The username and email live only in the git-ignored `settings.local.json`.
  - Keep usernames, opponents and game URLs out of commits, PRs and issues.
  - No Chrome is installed, so ask the user to check visuals.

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
- The Expected Points formula and the Great/Brilliant/Miss rules are unpublished, so they're approximated. The user accepted small differences, but wants exact matches where evidence allows.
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

- `tdd`: for the next ticket, test-first through the API seam.
- `pr`: for the PR body.
- `dataviz`: for #10's evaluation graph and accuracy display, and for any new colours.
- `domain-modeling`: if accuracy or reason terms need to go into `GLOSSARY.md`.
- `grilling`: if a calibration choice or a rule needs the user's decision.
- `codebase-design`: if the label rules outgrow `classify.ts`/`review.ts`.
