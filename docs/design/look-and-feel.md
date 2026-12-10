# Look and feel

Design decisions for improving how the web app (`web/`) looks and feels, settled by interview. Once settled, they become a spec and tickets in GitHub Issues.

## Where it starts (2026-12-10)

- **Screens:** one long page (Analysis, then Games with date filter, rating chart and table, then tool status, then Settings), and a Game Review page that replaces it. There is no router and no navigation bar.
- **Styling:** one plain `web/src/styles.css` (240 lines) with CSS variables for light and dark, which follow the system setting with no toggle. No framework or component library. System font.
- **Palette:** a warm grey neutral palette with a green accent. Label colours live in `web/src/colors.ts` but are copied by hand into the CSS.
- **Board:** react-chessboard with its default squares and pieces, at most 560 px wide. Last-move, selection and arrow styles are written inline.
- **Narrow screens:** one breakpoint (800 px, Game Review goes to one column). The games table doesn't adapt.
- **Icons:** Unicode and emoji only. No spinners or skeletons: loading is plain "Loading…" text.
- **Inconsistencies:**
  - Duplicated rules (`.page`, `.move`, `.tag`) and label hex colours repeated in the CSS.
  - Hard-coded colours outside the variables.
  - Mixed spacing units.
  - No favicon.

## Decisions

1. **Goals:** all three problems get fixed. The app should stop looking like an unfinished developer tool, things should be easy to find (no more one long page), and Game Review should feel less cramped and busy.
2. **Direction:** familiar to Chess.com users: dark charcoal, green accents, Chess.com-style board colours. We use our own name, logo and exact colour values, not Chess.com's branding.
3. **Navigation:** a left sidebar with sections, like Chess.com's. It has room for Training, Openings and Sparring later, and collapses to icons in a narrow window.
4. **Screens:** designed for a laptop, and still usable in a half-width window or on a tablet. No phone layout.
5. **Theme:** follows the Mac's light/dark setting by default, with a toggle in Settings that is remembered.
6. **Build:** plain CSS, cleaned up into one set of design tokens (colour, spacing, type) shared with `colors.ts`, so nothing is duplicated. No CSS framework and no component library.
7. **Delivery:** a series of small tickets under a "Look and feel" spec. You check each one on screen before the next.
8. **Sidebar sections:** the app name and logo at the top, then **Games** (home: list, date filter, rating chart), **Analysis** (queue, scope, progress) and **Settings** (settings, tool status, theme toggle). Training, Openings and Sparring stay hidden until each is built.
9. **Sidebar footer:** always shows analysis progress ("Analysing 12/40 · 8 min left" or "Paused") and a dot each for Stockfish and Ollama (green ready, grey off). Clicking a dot opens Settings. When the sidebar is collapsed to icons, the progress shrinks to a ring.
10. **Board colours:** green and cream squares, in our own shades.
11. **Pieces:** keep react-chessboard's own pieces (MIT). Chess.com's piece sets are proprietary.
12. **Icons:** Lucide (one dependency) for the sidebar and controls, replacing the emoji and Unicode controls. Move symbols (!!, !, ?!, ?, ??…) stay as text in coloured circles.
13. **Game Review layout:**
    - **Left:** the evaluation bar and board, as large as the window allows (no longer capped at 560 px), with the controls under the board.
    - **Right, a coach panel:** a thin evaluation-graph strip at the top; a coach card with the move's label badge, the Explanation and the Best Move; the move list with label symbols; and the engine's top 3, folded away by default.
    - **Summary:** accuracy and label counts move to a Summary card, shown before move 1 and reachable through a button at any time. They no longer sit permanently above the board.
14. **Typeface:** the Mac's system font, with one consistent type scale. No web font.
15. **Name and logo:** "My Chess Coach", with a simple knight's-head mark in the accent green, drawn as SVG and used as the favicon. Nothing resembling Chess.com's logo.
16. **Games screen:**
    - A restyled table, like Chess.com's game archive. Each row has a coloured result square (W green, L red, D grey), the opponent and both ratings, the opening, your accuracy next to Chess.com's, your Blunders, Mistakes and Misses as coloured symbol pills, and the date.
    - The whole row is clickable, with a hover highlight. Rows not yet analysed show "Analysing…" or "Not analysed".
    - In a narrow window, the opening and Chess.com accuracy columns drop away first.
    - The rating chart sits in its own card above the table, with the date-filter chips in the card's header.
17. **Analysis screen:** a large progress card (games done, time left, Pause/Resume); the scope picker as a segmented control (Last N days, Last N games, Date range, All) with a live estimate; and "Analyse" as the one primary action.
18. **Settings screen:** titled groups, each showing its status: **Chess.com account**, **Engine** (with Stockfish's dot), **Coach wording** (with Ollama's dot and an install hint when it is off) and **Appearance** (theme: System, Light, Dark).
19. **Loading:** grey placeholder shapes for the games table and Game Review, and a spinner inside buttons while they work.
20. **Motion:** subtle, about 150 ms, for the sidebar collapse, folding panels and hover states, plus the board's piece animation. Everything switches off under the Mac's Reduce motion setting.
21. **Addresses:** each screen has a hash address (`#/games`, `#/analysis`, `#/settings`, `#/review/<game>/<move>`). Back and forward work, a reload keeps your place, and a review position can be bookmarked. No routing library.
22. **Accessibility, in every ticket:**
    - Every colour pair is contrast-checked in light and dark with the `dataviz` validator.
    - Everything works from the keyboard, with a visible focus ring.
    - Labels never rely on colour alone.
    - Mistake orange vs good-move green, which look alike to red-blind viewers, gets fixed.
23. **Checking each step:** every PR carries before/after screenshots. They come from a private copy of the app on another port, using a copy of the database with analysis paused, photographed by Brave in headless mode.
24. **Tickets, in order** (each merged and checked on screen before the next; motion and loading states go into the ticket for their screen):
    1. **Foundation:**
       - Shared design tokens (CSS and `colors.ts`).
       - The charcoal and green palette in light and dark.
       - Green and cream board squares.
       - The Mistake-vs-green fix.
       - CSS clean-up, and the knight logo and favicon.
       - No layout changes.
    2. **App shell:** the sidebar (sections, collapse to icons, footer status), hash addresses and Lucide icons. Existing screens move into their sections unchanged.
    3. **Games screen:** the restyled table, the rating-chart card and loading placeholders.
    4. **Game Review:** the bigger board, coach panel, Summary card, icon controls and folding panels.
    5. **Analysis screen:** the progress card and the segmented scope picker.
    6. **Settings screen:** grouped fields with status, and the remembered theme toggle.
25. **Tracking:** a GitHub issue "Spec: Look and feel" linking this doc, with the six tickets as sub-issues, each `ready-for-agent` and blocked by the one before.
26. **Working:** one ticket at a time with `/implement`. Claude commits and reviews, then asks before each push and PR. The user checks screenshots and the app before merging.

## Open questions

None. Every branch was settled on 2026-12-10.
