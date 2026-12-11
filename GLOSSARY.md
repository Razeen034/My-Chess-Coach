# My Chess Coach

A personal chess coach that learns from a **Player**'s own Chess.com games and helps them improve through review, training and sparring.

## Language

**Player**:
The person being coached, identified by their Chess.com username.
_Avoid_: User, account, student

**Imported Game**:
A game the **Player** played on Chess.com, pulled in by their username.
_Avoid_: Match, PGN, record

### Judging moves

Move labels follow Chess.com's Game Review exactly. No labels of our own. **Brilliant** and **Great** are judged more leniently for lower-rated players, as on Chess.com.

**Expected Points**:
A player's chance of scoring in a position, from 1.00 (always winning) to 0.00 (always losing), worked out from the engine evaluation and the player's rating. A move is labelled by how many **Expected Points** it loses.
_Avoid_: Win chance, win probability, eval

**Accuracy**:
How closely a player's moves matched the engine's over one game, from 0 to 100, worked out from the win chance each move lost (Lichess's published method). Chess.com's own figure, where an **Imported Game** has one, is shown alongside as a check.
_Avoid_: Score, rating, precision

**Best Move**:
The move the engine would play; loses no **Expected Points**.
_Avoid_: Top move, engine move, correct move

**Brilliant**:
A good piece sacrifice: the **Best Move** or nearly so, giving up at least a piece's worth of material net, leaving the mover level or better, and not played from an already completely winning position.

**Great**:
The only good move in a position (every other move loses significant **Expected Points**), or the **Best Move** turning a position the mover was losing into equal or better after the opponent's error.

**Excellent**:
Almost as good as the **Best Move**.

**Good**:
A sound move that loses a few **Expected Points**.

**Book**:
A move that is part of opening theory.

**Inaccuracy**:
A move that loses some **Expected Points**; the mildest error label.

**Mistake**:
A move that loses a noticeable amount of **Expected Points**.

**Blunder**:
A move that loses a large share of **Expected Points**; the worst label.

**Miss**:
A move that fails to take advantage of the opponent's **Inaccuracy**, **Mistake** or **Blunder**: it gives back at least half of what that error handed over, without ending up worse off than before it (that would be a plain error).

**Reason**:
Why one of the **Player**'s **Inaccuracies**, **Mistakes**, **Blunders** or **Misses** went wrong, as facts found by built-in rules from the engine's lines (a piece left hanging, a missed fork, a missed mate…), each with a plain-English sentence. No language model decides them.
_Avoid_: Explanation (that is the reworded sentence), comment

**Explanation**:
A **Reason** reworded into a natural coaching sentence by the local language model. The model is given only the **Reason**'s facts, the move played with its label, the **Best Move** and the **Player**'s rating: never the position. When the model isn't running, the **Reason**'s own sentences are shown instead.
_Avoid_: Analysis, commentary

### Coaching modes

**Game Review**:
Going back through one **Imported Game** move by move, labelling each move and showing the **Best Move** wherever the **Player** went wrong.
_Avoid_: Analysis, post-mortem

**Training**:
Practice built from the **Player**'s own errors across many **Imported Games**.
_Avoid_: Drills, exercises

**Puzzle**:
A position from an **Imported Game** just before the **Player** played a **Blunder**, **Mistake** or **Miss**, where the **Player** must find the **Best Move**.
_Avoid_: Tactic, problem

**Weakness**:
A kind of error the **Player** makes again and again, such as leaving pieces undefended or missing forks. Each **Blunder**, **Mistake** or **Miss** is tagged with one.
_Avoid_: Common mistake, habit, pattern

**Lesson**:
Coaching on one **Weakness**: the principle a strong player follows, shown against the **Player**'s own moves, followed by **Puzzles** for that **Weakness**.
_Avoid_: Tutorial, course

**Step**:
Where a **Puzzle** is on its five-step climb. Each clean solve moves it up one, and it comes back after 1, 3, 7, 14, then 30 days; a miss sends it back to Step 1.
_Avoid_: Box, level, stage

**Mastered**:
A **Puzzle** solved cleanly at **Step** 5. It is never shown again unless the **Player** makes the same error in a new game.
_Avoid_: Learned, done, retired

**General**:
The catch-all **Weakness** for errors whose **Reason** names nothing more specific than a worse position or lost material. Its **Puzzles** are shown like any other, but it is never the **Weakness** Training focuses on.
_Avoid_: Other, misc

**Sparring**:
A game the **Player** plays against the coach, reviewed afterwards.
_Avoid_: Practice game, bot game

**Book Opening**:
An established, named opening line the **Player** learns and is checked against.
_Avoid_: Theory, prep

**Repertoire**:
The **Player**'s chosen set of **Book Openings**: one as White, one against 1.e4 and one against 1.d4. The coach recommends each from the **Player**'s **Imported Games**; it joins the **Repertoire** only once the **Player** accepts it.
_Avoid_: Opening plan, prep
