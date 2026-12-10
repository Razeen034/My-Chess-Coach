# Handoff: My Chess Coach

Written 2026-12-10 11:56 EST. Every claim below was true then but may have moved on. Check branches, PRs and issues (`git status`, `gh pr list`, `gh issue list`) before acting on any of it.

_Next session: ask whether the user has Chess.com's per-move labels for the comparison game (below). Then ask what comes next: the Game Review spec (#1) is finished and closed; the next features in its intro are Training, Book Openings and Sparring, each needing a spec first._

## Where things stand

- **Repo:** `/Users/razeen/Desktop/My-Chess-Coach`, public at https://github.com/Razeen034/My-Chess-Coach. The tracker is GitHub Issues (see `CLAUDE.md`, `docs/agents/`).
- **Local checkout:** `master` at `1e988ff`, clean apart from this file. No open PRs. Merged local branches (`issue-7`…`issue-22`) can be deleted if the user wants.
- **Done on `master`:**
  - #2 Settings, #3 import, PR #13 (paging, date filter, rating graph)
  - #4 background analysis, #5 Game Review, #6 Book moves, #7 Miss/Great/Brilliant/Book labels
  - #10 accuracy, label counts and evaluation graph (PR #19)
  - #8 rule-based Reasons (PR #20)
  - #9 Explanations worded by Ollama (PR #21)
  - #22 time-estimate bug (PR #23)
- **Open:** nothing. Spec #1 was closed on 2026-12-10 with a comment listing its tickets and PRs.
- **The user's app** (`npm run dev`: API on 127.0.0.1:3001, Vite on 5173, real data in `data/coach.sqlite`) was running at 11:56. It reloads on edits; never start a second analysing server alongside it. Check it through `curl localhost:3001/api/...`. A safe way to run review code without it is a script over a `sqlite3 .backup` copy of the DB in the scratchpad, with a stub `analysis` that reads `position_evals`.
- **Analysis:** all 512 games in the queue are done; scope is the last 30 days (166 games, all analysed). The pace for estimates is unmeasured since #22 (starting guess 0.25 s/position), so "all games" reads ~15 h until a real run of ≥ 30 searched positions.
- **Ollama:** not installed on this Mac and no model set in Settings, so Game Review shows the rule-based sentences. Nothing in #9 has run against a real model. To try it: install Ollama, `ollama pull qwen3:14b`, set the model in Settings.

## Findings not recorded elsewhere

**Accuracy vs Chess.com, re-measured on all 357 analysed games with Chess.com accuracy (714 numbers):** average miss 11.0 points, bias +1.4, correlation 0.67, 35 % within 5.
- By Chess.com's score: below 40, ours is 21 points higher (n 95, correlation −0.09); 40–60 and 60–75 within ~3 on average; 75+ bias −0.2.
- Tuning was tried (curve steepness, harmonic weight, plain win % vs rating-scaled Expected Points, skipping Book moves), fitted on even games and checked on odd ones. Best: Expected Points with a steeper curve, test miss 11.1 → 10.5. Not worth it.
- Chess.com's very low scores (2–10) come with few errors by our engine (e.g. 9.4 with 1 Blunder in 31 moves), so it is an engine difference, not a formula one. **Recommendation given to the user: leave the formula as it is.** They haven't objected.

**Reasons (#8) on 40 real games:** 217 Player errors; 140 get a named fact, 77 only the `positionWorse` fallback. Known rough edges are in PR #20's body.

**Comparison game** (the Player's 14-move Caro-Kann loss as White on 2026-12-09; find it in `imported_games`): our accuracy 35.4 / 31.9 vs Chess.com 44.4 / 43.9. Our current labels were shown to the user, and they have shifted since #7 (e.g. 2.Qh5 Inaccuracy, 13.Ng5 Miss), so the old "26 of 28 match" is out of date. The user was asked to paste Chess.com's per-move labels; if they do, diff them before tuning and don't overfit to one game. Earlier details: `git show 8488152:docs/handoff.md`.

## Decisions still in force

- See `git show 8488152:docs/handoff.md` for the #5–#7 decisions (no extra engine work for Great, no re-queueing, Book replaces the label everywhere, Brilliant = piece sacrifices ≥ 2 pawns, evaluation bar on plain win %, labels on rating-scaled Expected Points).
- Accuracy uses plain engine win % (user's choice in #10, over the ticket's Expected Points wording).
- The Explanation prompt holds the Reason's facts, the move played with its label, the Best Move and the Player's rating, never the position. This goes beyond #9's "only the facts" on purpose; `GLOSSARY.md` says so.
- Wording that names a move or square absent from the prompt is discarded (user story 39). Fallbacks are never cached, server or browser.

## Conventions

- **Per ticket:** branch `issue-<N>-<slug>`; tests first through the API with the scripted engine (`server/fixtures/fakeEngine.ts`: `scoreAfter`, `bestMoveAfter(moves, uci, line?)`, `runnerUpAfter`) and the harness (`server/fixtures/testApp.ts`: `withoutBook()`, `playAsWhite(moves)`, stand-in wording model `h.wording`); run tests, typecheck, build and a smoke run; PR with `Closes #N` via the `pr` skill. This session the user approved committing as part of `/implement` and approved each push/PR.
- **Handoffs:** `/handoff` overwrites this one file.
- **No Prettier.** Don't run `npx prettier`.
- **DB migrations** in `server/db.ts`; the user's DB is at 4 after #9 (`explanations` table) once the app has started on it.
- **Privacy:** the repo is public. Keep usernames, email, opponents and game URLs out of commits, PRs and issues.
- **Colours** in `web/src/colors.ts`; validate any new one with the `dataviz` validator. Known weakness: Mistake orange vs good-move green is ΔE 2.9 for red-blind viewers.
- **The user prefers** plain language, yes/no recommendations, strongest analysis, live progress, and matching Chess.com where evidence allows.

## Suggested skills

- `grilling`: if the user wants to revisit calibration or plan the next feature (Training, Book Openings, Sparring in spec #1's intro).
- `tdd`: for any follow-up fix or new ticket.
- `pr`: for every PR body.
- `code-review`: after each ticket, as done this session.
- `diagnosing-bugs`: if Ollama wording misbehaves once the user installs it.
