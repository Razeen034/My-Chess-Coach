# Handoff: My Chess Coach

Written 2026-12-10 16:27 EST. Every claim below was true then but may have moved on. Check branches, PRs and issues (`git status`, `gh pr list`, `gh issue list`) before acting on any of it.

_Next session: ask whether to start #27 (Analysis screen), then #30 (Settings screen and theme toggle). Those two finish the look-and-feel spec #24._

## Where things stand

- **Repo:** `/Users/razeen/Desktop/My-Chess-Coach`, public at https://github.com/Razeen034/My-Chess-Coach. The tracker is GitHub Issues (see `CLAUDE.md`, `docs/agents/`).
- **Local checkout:** `master` at `feb305d`, clean. No open PRs. Only `master` exists, locally and on GitHub; merged branches are deleted after each merge, which the user approved.
- **Open issues:** spec #24 "Look and feel" and its last two tickets: #27 (Analysis screen) and #30 (Settings screen and theme toggle). #30 is blocked by #27.
- **Done on `master` since the last handoff:**
  - Game Review spec #1, closed: #8 rule-based Reasons (PR #20), #9 Ollama Explanations (PR #21).
  - Bug fixes: #22 time estimate learned its pace from cached positions (PR #23); #34 Re-analyse offered for games already analysed at the current depths (PR #35).
  - Look and feel: #25 tokens, palette, board and logo (PR #31); #28 sidebar shell and hash addresses (PR #32); #26 Games screen (PR #33); #29 Game Review layout (PR #36).
- **The user's app** (`npm run dev`: API on 127.0.0.1:3001, Vite on 5173, real data in `data/coach.sqlite`). Don't start a second analysing server on the real database.
- **Ollama:** not installed on this Mac, and no model is set, so Explanations fall back to the rule-based sentences. Nothing in #9 has run against a real model.

## Look and feel: how the work runs

- **Decisions:** all 26 are in `docs/design/look-and-feel.md`; the spec is #24. Each ticket's acceptance criteria are in its issue.
- **Per ticket:** branch `issue-<N>-<slug>`; tests first; run the typecheck, the full suite and the build; commit; run the two-axis review (the `code-review` skill, Standards and Spec in parallel); fix what it finds and commit; then **ask before pushing**. The PR body (`pr` skill) carries before/after screenshots attached with `gh pr create --attach`.
- **Stylesheet rules** are enforced by `web/src/styles.test.ts`:
  - colours, spacing, font sizes and radii come only from tokens;
  - no rule is defined twice;
  - components contain no colour literals.
  
  Label, result, engine, white and ink colours live in `web/src/colors.ts`, which injects them as CSS variables ahead of `styles.css`.
- **Screenshots without touching the user's data:**
  - **Private copy:** `sqlite3 data/coach.sqlite ".backup <scratch>/coach.sqlite"`, set `app_state.analysis_paused = 1` in the copy, and copy `settings.local.json` too. Run `CHESS_COACH_DB=<copy> CHESS_COACH_SETTINGS=<copy> PORT=3101 npx tsx server/main.ts`, after `npm run build`. That server doesn't reload, so restart it after any server-side change.
  - **Driving it:** puppeteer-core, installed in the scratchpad (not the repo), drives the installed **Brave** (`/Applications/Brave Browser.app/Contents/MacOS/Brave Browser`). There are no Chrome or browser MCP tools here. The scratchpad scripts (`shoot.js` and the rest) will be gone in a new session, so rebuild them.
  - **Privacy:** the repo is public. Before every picture, replace the username, the opponents' names and the email, including in input values (Settings shows the username and email in its fields). Remove `chess.com` hrefs.
  - **Gotchas:**
    - Game Review keeps a live engine connection open, so wait for `.board` or `domcontentloaded`, never `networkidle0`.
    - Puppeteer's default 800 px viewport triggers the narrow layouts; set the viewport explicitly.

## Findings and decisions not recorded elsewhere

- **Accuracy vs Chess.com**, on all 357 analysed games with Chess.com accuracy (714 numbers): average miss 11.0 points, correlation 0.67. Below a Chess.com score of 40, ours runs 21 points higher, and the two don't correlate there. Formula tuning (fitted on half the games, tested on the other half) only improved the miss from 11.1 to 10.5. **Leave the formula as it is:** the gap is an engine difference.
- **Label colours** were re-picked in #25. Good-move green is `#2d8152` and Mistake `#e77412`, colour-blind ΔE 7.7. That sits in the validator's 6–8 band, which is legal because every label always shows its symbol. A pair reaching 8.7 failed white badge text (4.45:1). Arrows get a dark halo, because no square colour keeps every arrow readable. The old "Mistake vs green ΔE 2.9" weakness is **fixed**.
- **Comparison game** (the user's 14-move Caro-Kann loss as White on 2026-12-09): still waiting for Chess.com's per-move labels from the user. Our labels have shifted since #7, so "26 of 28 match" is out of date.
- **Re-analyse** now only counts and requeues games not analysed at the current depths (#34). The pace for time estimates is unmeasured until a real run of at least 30 searched positions; until then it uses the starting guess of 0.25 s per position.
- **Accuracy is on plain engine win %.** This was the user's choice in #10.
- **The Explanation prompt holds** the Reason's facts, the move with its label, the Best Move and the rating, never the position. Model wording that names a move or square outside the prompt is thrown away.

## Conventions

- **No Prettier.** Don't run `npx prettier`.
- **DB migrations** go in `server/db.ts`. The user's database is at 4 (`explanations`).
- **Privacy:** keep usernames, the email, opponents and game URLs out of commits, PRs, issues and screenshots.
- **Shell:** the default shell is zsh. Unquoted `${x:+--flag $x}` passes one argument, and an unmatched glob errors out. Use bash scripts for anything clever.
- **The user prefers** plain language, a recommendation with every question, live progress, matching Chess.com where evidence allows, and asking before each push or PR.

## Suggested skills

- `tdd`: for #27 and #30.
- `code-review`: after each ticket (Standards and Spec reviews in parallel).
- `pr`: for each PR body.
- `dataviz`: if #27's progress card or #30's theme work needs new colours. Its validator is `scripts/validate_palette.js`.
- `grilling`: if the user wants to plan the next feature after #24 (Training, Book Openings, Sparring; each needs a spec).
