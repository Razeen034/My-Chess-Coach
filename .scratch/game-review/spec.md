# Spec: Game Review

Status: ready-for-agent

## Problem Statement

I'm a 600-rated Chess.com rapid player trying to reach 1000. After a game I don't know which of my moves were wrong, what I should have played instead, or why. Chess.com's own Game Review is limited unless you pay, and it doesn't build up a picture across all my games. I want my own coach, running on my Mac at no cost, that pulls in every rapid game I've played. For every move it should tell me how good it was using the labels I already know from Chess.com, what the **Best Move** was when I went wrong, and in plain English why.

## Solution

A local web app with a small server on the Player's Mac. The Player enters their Chess.com username once.

- The app imports every rapid game they've played (**Imported Games**). It analyses them in the background with native Stockfish, newest game first, and fetches new games whenever it opens.
- For any analysed game, **Game Review** steps through the game move by move on a board. Every move carries one of Chess.com's ten labels (**Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder, Miss**).
- Every **Inaccuracy, Mistake, Blunder** and **Miss** also shows the **Best Move** and a short reason ("you left your knight on f3 undefended; the Best Move was Be2").
- Reasons are worked out by Stockfish and built-in rules. A local LLM (Ollama) rewords them into natural coaching sentences when it's running. When it isn't, the rule-based reason is shown.
- Chess.com's own accuracy score, where Chess.com supplies it, is shown next to ours as a sanity check.

This is the first of four features (Game Review, Training, Book Openings, Sparring). It lays the foundation the others build on: the imported games, the per-move analysis and labels, and the reasons.

## User Stories

### Setup

1. As a Player, I want to enter my Chess.com username once, so that the coach knows whose games to import.
2. As a Player, I want my contact email kept in a local settings file that is never committed, so that Chess.com can identify the app without my email ending up in the code.
3. As a Player, I want to be told clearly if my username doesn't exist on Chess.com, so that I can fix a typo.
4. As a Player, I want the app to work without any paid service or API key, so that using it costs nothing.
5. As a Player, I want to be told whether Stockfish and the local LLM were found on my Mac, so that I know what's missing if something doesn't work.

### Import

6. As a Player, I want every rapid game I've ever played on Chess.com imported, so that the coach sees my whole history.
7. As a Player, I want only rapid games imported for now, so that blitz and bullet don't distort my coaching.
8. As a Player, I want rapid games of any time control (10|0, 15|10, …) included, so that everything in my rapid rating pool counts.
9. As a Player, I want new games fetched automatically whenever I open the app, so that my latest game is ready to review without any effort.
10. As a Player, I want re-importing to never create duplicate games, so that my history stays accurate.
11. As a Player, I want months that have already been imported and haven't changed to be skipped, so that syncing is fast and polite to Chess.com.
12. As a Player, I want the import to keep going if one month or one game fails to load, so that one bad record doesn't block everything else.
13. As a Player, I want each Imported Game to keep its date, colour, opponent, both ratings, result, time control and the link back to Chess.com, so that I can recognise the game.

### Background analysis

14. As a Player, I want games analysed in the background, so that I can use the app while a long first import runs.
15. As a Player, I want the newest games analysed first, so that my recent games are reviewable within minutes.
16. As a Player, I want to see analysis progress (games done / total), so that I know how long the first import will take.
17. As a Player, I want analysis to resume where it left off after I close and reopen the app, so that hours of work aren't lost.
18. As a Player, I want a game that's still being analysed shown as "analysing" rather than half-labelled, so that I never see misleading partial results.
19. As a Player, I want each position given a consistent amount of engine time, so that labels are accurate and comparable between games.

### Game list

20. As a Player, I want a list of my Imported Games, newest first, so that I can pick one to review.
21. As a Player, I want each game in the list to show date, colour, opponent, result and my number of Blunders, Mistakes and Misses, so that I can spot the games worth reviewing.
22. As a Player, I want to see whether each game has been analysed yet, so that I know what's ready.

### Reviewing a game

23. As a Player, I want to step through a game move by move on a board, forwards and backwards, so that I can relive it.
24. As a Player, I want the board oriented from my colour's side, so that I see the game as I played it.
25. As a Player, I want every move, both mine and my opponent's, to carry its Chess.com label, so that I can see exactly where the game turned.
26. As a Player, I want labels shown with the familiar Chess.com names and nothing invented, so that I don't have to learn a new vocabulary.
27. As a Player, I want to jump straight to my next Inaccuracy, Mistake, Blunder or Miss, so that I can go through my errors quickly.
28. As a Player, I want the Best Move shown on the board as an arrow wherever I played an Inaccuracy, Mistake, Blunder or Miss, so that I can see what I should have played.
29. As a Player, I want a plain-English reason for each of my errors, so that I understand *why* the move was wrong, not just *that* it was.
30. As a Player, I want the reason to name the concrete problem (a hung piece, a missed capture, a missed fork, ignoring the opponent's threat, a missed mate), so that I learn something I can apply next game.
31. As a Player, I want a Miss to explain what my opponent's error allowed and what I should have taken, so that I learn to punish mistakes.
32. As a Player, I want to see how my Expected Points changed with each move, so that I understand how big each error was.
33. As a Player, I want an evaluation graph across the whole game, so that I can see at a glance where it swung.
34. As a Player, I want Book moves labelled as Book and named by their opening (e.g. "Italian Game: Giuoco Piano"), so that I know which opening I played and where I left theory.
35. As a Player, I want a summary for the game: my accuracy, and how many of each label I played, so that I can compare games.
36. As a Player, I want Chess.com's own accuracy shown next to ours when Chess.com has it, so that I can judge how close our analysis is.
37. As a Player, I want a link to the game on Chess.com, so that I can open the original.
38. As a Player, I want reasons to still appear when the local LLM is off, so that the coach works even when Ollama isn't running.
39. As a Player, I want the local LLM never to change which move is best or what went wrong, only how it's worded, so that I can trust every explanation.

## Implementation Decisions

**Architecture** (ADR 0001): a TypeScript local web app.
- A browser front end (React, with a chessboard component).
- A small local TypeScript server that owns all work: Chess.com fetching, native Stockfish, the Ollama client and SQLite storage.
- The browser talks only to the local server.

**Modules** (deep modules behind small interfaces):
- **Chess.com client**: lists a Player's monthly archives and fetches a month's games.
  - Requests are sent one at a time, never in parallel, with a User-Agent containing the Player's contact email from local settings.
  - Honours ETag/Last-Modified so unchanged months are skipped.
  - Returns raw game records (PGN, `time_class`, `time_control`, ratings, result, `url`, `end_time`, `eco`, optional `accuracies`).
- **Game import**: turns raw records into Imported Games.
  - Keeps only `time_class == "rapid"`.
  - Deduplicates by Chess.com game URL.
  - Works out the Player's colour and rating at the time of the game.
  - Records which archive months are done.
- **Engine adapter**: a small interface ("evaluate this position for a fixed time budget; return the evaluation and the Best Move with its line").
  - The real implementation drives the native Stockfish binary over UCI.
  - Default budget is about 0.5 s per position, read from settings.
- **Analysis queue**: a persistent background job list.
  - Analyses whole games, newest first, and stores per-position evaluations.
  - Resumes after restart.
  - A game becomes "analysed" only when every position is done.
  - Exposes progress.
- **Move classification**: a pure module.
  - Input: evaluations before and after each move, the mover's rating, the opponent's previous move's label, and whether the move is Book.
  - Output: one of the ten labels.
  - **Expected Points:** a logistic function of the engine evaluation, adjusted by rating. Chess.com's formula is unpublished, so this is an approximation with tunable constants. Accepted by the Player.
  - **Labels from Expected Points lost:** Best 0.00, Excellent ≤ 0.02, Good 0.02–0.05, Inaccuracy 0.05–0.10, Mistake 0.10–0.20, Blunder ≥ 0.20. These are Chess.com's published cutoffs.
  - **Book:** the position is in the opening database.
  - **Miss:** the opponent's previous move was an Inaccuracy, Mistake or Blunder, and this move gives back most of the opportunity it created.
  - **Great:** the only move that doesn't lose significant Expected Points, or a move that turns a losing position into equal or better.
  - **Brilliant:** a Best or near-Best move that sacrifices material, leaves the mover not worse, and wasn't played from an already completely winning position.
  - The Great/Brilliant/Miss rules are approximations of Chess.com's published descriptions, and are lenient at lower ratings as Chess.com describes.
- **Opening database**: Lichess's `chess-openings` dataset (CC0), bundled locally.
  - Looks up a position and returns whether it is Book plus the opening name.
  - Fully offline (ADR 0003).
- **Reason finder**: a pure module, with no LLM.
  - Given a position, the move played, the Best Move and their engine lines, it returns structured facts.
  - Facts are things like: a piece left hanging, material lost, a missed capture of a free piece, a missed fork, a missed mate in N, ignoring the opponent's threat, a missed punishment (for Miss).
  - Each fact comes with a plain-English template sentence.
  - The facts are the seed for the future Weakness tagging in Training.
- **Explainer**: turns a reason finder's facts into a coaching sentence via the local Ollama LLM (ADR 0002).
  - The prompt contains only the facts. The LLM is never asked to judge the position.
  - If Ollama isn't reachable, times out or errors, the template sentence is used.
  - Explanations are generated on demand when a game is reviewed, then cached.
- **Accuracy**: a per-game accuracy for each side, worked out from Expected Points lost per move. It's shown next to Chess.com's `accuracies` when those are present.
- **Settings**: a local file, git-ignored, holding:
  - Chess.com username
  - contact email
  - Stockfish path
  - Ollama URL and model
  - engine time per position
- **Storage**: SQLite holds Players' Imported Games, per-position analysis, move labels, cached explanations, imported-month bookkeeping and the analysis queue.

**Local server API** (the test seam). Endpoints:
- read and save settings, and check whether Stockfish and Ollama are reachable
- start a sync (fetch new games and queue them)
- analysis progress
- the game list, with per-game label counts and analysed status
- one game's Game Review: moves, per-move label, Expected Points before and after, Best Move for errors, reason, opening name for Book moves, game summary, our accuracy and Chess.com's accuracy
- the explanation for one move, generated or cached

## Testing Decisions

**What makes a good test here:** it exercises external behaviour through the local server API (request in, response out) and never reaches into internal modules or the database layout. So the internals can be restructured without rewriting tests.

**The seam:** the local server API is the main and almost the only seam. Three outside dependencies are swapped for stand-ins at their adapters:
- **Chess.com client**: replaced by saved real archive responses (fixtures). Tests never hit the network. Fixtures cover rapid and non-rapid games, increment time controls, games with and without `accuracies`, an unknown username, and a failing month.
- **Engine adapter**: replaced by a scripted engine returning chosen evaluations and Best Moves per position. This makes label boundaries testable exactly, e.g. a move losing exactly 0.10 Expected Points is a Mistake, Book positions are labelled Book, and a Miss follows an opponent Blunder.
  - A small set of slower integration tests runs real Stockfish at low depth, to prove the UCI adapter works.
- **Explainer's LLM**: replaced by a stand-in that echoes the facts it received. Tests assert that the facts given to it are correct, and that the template fallback is used when the LLM fails or is unreachable.

**What gets tested through the seam:**
- import filtering and deduplication
- incremental sync
- newest-first analysis order and resumption after restart
- the "analysing" state hiding partial results
- every label rule
- Best Move and reason present for every Inaccuracy, Mistake, Blunder and Miss
- opening names on Book moves
- per-game summaries and accuracy
- Chess.com accuracy passthrough

**Pure-module exception:** move classification and the reason finder are pure and full of edge cases. If testing every threshold through the API becomes unwieldy, table-driven tests directly against those two modules are acceptable. Prefer the API seam first.

**Front end:** a light smoke check only, e.g. a review page renders a game and the next-error button moves to the next error.

**Prior art:** none. The repo is empty, so these tests set the pattern for later features.

## Out of Scope

- Training: Puzzles, spaced repetition, Weakness tagging and Lessons. The reason finder's facts are built here so Training can reuse them.
- Book Openings and the Repertoire, including the Repertoire move and "left your Repertoire line" notes in Game Review.
- Sparring.
- The Today and Progress pages.
- Blitz, bullet and daily games.
- Weighting games by closeness to current rating, which belongs to Training and Openings.
- Desktop or mobile packaging, multiple Players, accounts, any server off the Player's Mac.
- Claude, or any paid or cloud AI service.
- Matching Chess.com's labels exactly. Approximations of the unpublished parts are accepted.

## Further Notes

- **Read first:** `GLOSSARY.md` for vocabulary, and ADRs 0001–0003 in `docs/adr/`.
- **First-import cost:** a large rapid history can take hours of background analysis at about 0.5 s per position. Newest-first ordering makes this acceptable.
- **Tuning against Chess.com:** the Expected Points constants and Great/Brilliant/Miss rules will need tuning. Comparing our accuracy with Chess.com's `accuracies` across many Imported Games is the feedback loop for that.
- **Opponent moves:** these are labelled too, since a Miss depends on the opponent's previous label. Reasons are generated only for the Player's own errors.
- **Prerequisites:** Stockfish and Ollama must be installed on the Mac. The settings check should say clearly when either is missing.
- **Repo:** git is initialised. `.gitignore` already excludes `settings.local.json`, `.env*` and SQLite files. Use one of those names for the local settings and database, so the Player's email and game data are never committed.
