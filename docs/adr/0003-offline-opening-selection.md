# Opening recommendations are fully offline

The coach chooses Repertoire openings using only the Player's Imported Games, a local copy of Lichess's named-openings list (CC0) and local Stockfish. No outside opening statistics are used. Candidates are every known named opening, ranked higher when they start with moves the Player already plays. Each is judged by the advantage the Player has on leaving the opening and by whether they played the Book moves. Wins and losses don't count. Games played near the Player's current rating count most. An opening needs at least 20 games before it is judged.

## Considered Options

- **Lichess Opening Explorer (win rates by rating band)**: rejected. The Player wants the app fully offline, and since 2026 the explorer requires a Lichess account token.
