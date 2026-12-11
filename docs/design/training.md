# Training: Puzzles

Design decisions for **Training**, settled by a prototype and an interview on 2026-12-10. Once settled, they become a spec and tickets in GitHub Issues. This covers Puzzles only; **Lessons** are a separate spec, later.

The queue rules were tried in a throwaway click-through prototype: `server/training-queue.prototype.html` on the branch `prototype-training-queue` (open the file by double-clicking; nothing is saved).

## Where it starts (2026-12-10)

- **Labels and Reasons are not stored.** Game Review works them out each time from the cached engine evaluations (`buildReview` in `server/review.ts`).
- **Your errors:** 971 analysed games (all 10-minute rated, April 2021 to now) hold 3,540 errors by the Player: 1,205 Blunders, 1,259 Mistakes, 1,076 Misses. The analysis scope is 365 days, and all 683 games from the last 12 months are analysed.
- **Reasons' first facts:** missed punishment 1,076 (every Miss starts with it), position worse 652, material lost 619, ignored threat 408, hanging piece 395, allowed mate 206, missed capture 96, missed mate 69, missed fork 19.
- **Repeats:** only 17 error positions occur in more than one game.
- **Stored evaluations** mostly keep only the best line, so judging any other move needs a fresh search. The live engine (`server/live.ts`) already does short searches for Game Review.

## Decisions

### What becomes a Puzzle

1. **Scope:** this spec is Puzzles only. Lessons get their own spec once Weakness tagging has been seen on real Puzzles.
2. **Which errors:** every **Blunder**, **Mistake** and **Miss** by the Player. No Inaccuracies.
3. **Which games:** only games from the last 12 months, as a rolling window. When a game ages out, its Puzzles that were never started stop being offered. Puzzles already started keep their schedule until Mastered or withdrawn.
4. **Only analysed games:** Training never queues analysis. A game's Puzzles appear once background analysis finishes it. A smaller analysis scope means fewer new Puzzles.
5. **One Puzzle per position:** a Puzzle is keyed by its position (FEN without move counters, as `positionKey`). The same error in two games lands on one Puzzle with two source games.
6. **Weakness from the most specific fact**, not the first one. In order of preference:
   - a specific fact: allowed mate, missed mate, missed fork, hanging piece, ignored threat, missed capture;
   - then missed punishment, giving **Not punishing errors**;
   - then **General**, for position worse and material lost.

   General Puzzles are shown like any other, but General never counts as the top Weakness when choosing new Puzzles.

| Fact | Weakness | Hint |
|---|---|---|
| allowed mate | Allowing mates | Your king is in danger. |
| missed mate | Missing mates | Look hard at the enemy king. |
| missed fork | Missing forks | One move can attack two things. |
| hanging piece | Leaving pieces undefended | Something of yours is undefended. |
| ignored threat | Ignoring threats | Your opponent is threatening something. |
| missed capture | Missing free material | Something of theirs can be taken. |
| missed punishment | Not punishing errors | Your opponent just made an error: punish it. |
| position worse, material lost | General | Compare what each side is threatening. |

### When a Puzzle is shown (validated in the prototype)

7. **Five Steps:** a clean solve moves a Puzzle up one Step, and it comes back after 1, 3, 7, 14, then 30 days. A clean solve at Step 5 makes it **Mastered**: never shown again unless the Player makes the error again.
8. **A miss** sends it back to Step 1, due tomorrow, and it is shown once more at the end of that session as practice. The practice try doesn't change its schedule.
9. **Solved with the hint:** it keeps its Step and is due tomorrow.
10. **Skipping** or stopping early leaves a Puzzle's schedule unchanged.
11. **Today's training:** due Puzzles first (most overdue first, then lowest Step), at most 8 a session. Then up to 3 new Puzzles a day, counted when answered, chosen by top Weakness, then worst label (Blunder, Mistake, Miss), then newest game. Once today's 3 new are used, there's nothing more until tomorrow: no "Train more".
12. **The same error again** in a newly analysed game sends the Puzzle back to Step 1, due today, even if it was Mastered. A Puzzle that hasn't been started just gains another source game.
13. **Re-analysis** re-labels a game's Puzzles. If a move is no longer a Blunder, Mistake or Miss, its Puzzle is withdrawn quietly, keeping its history.
14. **A day** is the local calendar day, rolling over at midnight. Skipped days pile up as overdue, and the cap of 8 works through them oldest first. Neither 3 new a day nor 8 a session is a setting for now.

### Answering

15. **One move:** a Puzzle asks for the single move the Player should have played.
16. **Judging:** each try gets a short engine search (about a second) and a label from the existing rules. **Best**, **Excellent**, **Great** and **Brilliant** count as solved.
17. **Without Stockfish**, Training still works, but only the stored Best Move counts, with a one-line note saying so.
18. **One hint per Puzzle:** the Weakness in words (the table above). It never shows a square or a move.

### Screens

19. **Sidebar:** Training comes right after Games (Games, Training, Analysis, Settings), at `#/training`.
20. **Training home:** today's numbers (due, new, Mastered), one **Start training** button, and the Weakness table: each Weakness with its active Puzzles, Mastered count and first-try solve rate, with the top one marked. When nothing is left for the day, it says when the next Puzzle is due.
21. **Puzzle, before answering:** the board faces the Player's colour. The heading says "Find a better move", and a line gives the game's date, the move number and the label ("You played a Blunder here"). The move actually played stays hidden. Moves are made by dragging or clicking, as in Game Review.
22. **Puzzle, after answering:** the screen shows:
    - solved or not;
    - the Best Move as an arrow;
    - the try's label;
    - "In the game you played Nf3";
    - the Reason, or the Explanation when Ollama is on;
    - **Open in Game Review** at that move, and **Next**.

### Storage

23. **Stored, not derived:** a Puzzles table and an attempts table, added as a migration in `server/db.ts`.
    - **Puzzles:** position, source games and moves, label, Weakness, Step, due date, status (new, learning, Mastered, withdrawn).
    - **Attempts:** date and result.

    Puzzles are created when a game's analysis finishes, with a one-off backfill for games already analysed. Rebuilding ~680 reviews to pick today's Puzzles would be far too slow.

## Delivery

24. **Five tickets** under a "Training (Puzzles)" spec, in order, each usable on its own:
    1. **Puzzles from analysed games:** the tables, creation when analysis finishes, the backfill, the 12-month window, Weakness tagging and merging by position. Shown first as a plain count on the Training home.
    2. **Today's training:** the queue and scheduling rules, the Training home and the sidebar entry. Only the Best Move counts at this stage.
    3. **Judging tries with the engine:** Best, Excellent, Great and Brilliant count as solved. Without Stockfish, only the Best Move counts.
    4. **After the answer:** the arrow, the try's label, the move played in the game, the Reason or Explanation, Open in Game Review, and the hint.
    5. **Keeping Puzzles current:** re-analysis re-labels or withdraws Puzzles, the same error again sends a Puzzle back to Step 1, and Puzzles age out of the window.

## Later

- **Lessons:** a separate spec, once Weakness tagging has been seen on real Puzzles.
- **Puzzle lines** (the opponent replies and the Player keeps going) if one-move Puzzles feel too easy.
