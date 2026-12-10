import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Chessboard, defaultArrowOptions } from "react-chessboard";
import { ChartColumn, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, type LucideIcon } from "lucide-react";
import { Chess, type Square } from "chess.js";
import type { GameReview as Review, ReviewResult, ReviewedMove } from "../../server/review.ts";
import type { LiveView } from "../../server/liveService.ts";
import type { Score } from "../../server/engine.ts";
import type { Explanation } from "../../server/explainer.ts";
import { expectedPoints, flip, labelFor, ERROR_LABELS, LABELS, type Label } from "../../server/classify.ts";
import { cachedView, useLive } from "./live.ts";
import { EvalGraph } from "./EvalGraph.tsx";
import { ENGINE_COLOR, GOOD_MOVE_COLOR, LABEL_COLOR } from "./colors.ts";

/** The Mac's "Reduce motion" setting, read as the board renders: the board then moves pieces without animating them. */
const reduceMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Arrows in their full label colours, a little see-through so the piece underneath shows. */
const ARROW_OPTIONS = { ...defaultArrowOptions, opacity: 0.85 };

/** Chess.com-style marks shown beside each label. */
export const LABEL_SYMBOL: Record<Label, string> = {
  Brilliant: "!!",
  Great: "!",
  Best: "★",
  Excellent: "👍",
  Good: "✓",
  Book: "📖",
  Inaccuracy: "?!",
  Mistake: "?",
  Miss: "✗",
  Blunder: "??",
};

/**
 * The board position (moves played so far) just before the Player's next error after `position`,
 * or null when there are no more. Errors are given as move plies (1-based).
 */
export function nextError(playerErrors: number[], position: number): number | null {
  const e = playerErrors.find((p) => p - 1 > position);
  return e === undefined ? null : e - 1;
}

export function previousError(playerErrors: number[], position: number): number | null {
  const e = [...playerErrors].reverse().find((p) => p - 1 < position);
  return e === undefined ? null : e - 1;
}

/** Plain engine win chance for White, 0–100 (Lichess's curve, no rating). */
export function whiteWin(score: Score): number {
  if ("mate" in score) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  return Math.round(1000 / (1 + Math.exp(-0.00368208 * score.cp))) / 10;
}

/** "+1.4", "−0.3", "M3", "−M2" from White's side. */
export function formatScore(score: Score): string {
  if ("mate" in score) return score.mate === 0 ? "#" : `${score.mate < 0 ? "−" : ""}M${Math.abs(score.mate)}`;
  const p = score.cp / 100;
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}`;
}

/**
 * Loads a game's review, asking for analysis first when the game hasn't been analysed yet. It opens at
 * `initialPly` and reports each move change, so the address can keep the place.
 */
export function GameReview({
  url,
  initialPly = 0,
  onPlyChange,
  onBack,
}: {
  url: string;
  initialPly?: number;
  onPlyChange?: (ply: number) => void;
  onBack: () => void;
}) {
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let requested = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/review?url=${encodeURIComponent(url)}`);
        const body = await res.json();
        if (stop) return;
        if (!res.ok) return setError(body.error ?? "Couldn't load this game.");
        setResult(body);
        if (!body.ready) {
          if (body.analysis === "failed") return;
          if (!requested && (body.analysis === null || body.analysis === "queued")) {
            requested = true; // jump the queue
            await fetch("/api/analysis/game", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ url }),
            });
          }
          timer = setTimeout(load, 2000);
        }
      } catch {
        if (!stop) setError("Can't reach the local server.");
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [url]);

  return (
    <main className="page review-page">
      <button type="button" className="secondary back" onClick={onBack}>
        ← Games
      </button>
      {error && <p className="error">{error}</p>}
      {!error && !result && <ReviewPlaceholder />}
      {result && !result.ready && (
        <section className="card">
          <h2>Game Review</h2>
          <p className="hint">
            {result.analysis === "failed"
              ? "This game's record couldn't be read, so it can't be reviewed."
              : "Analysing this game… it will open as soon as it's done."}
          </p>
        </section>
      )}
      {result?.ready && <ReviewView review={result.review} initialPly={initialPly} onPlyChange={onPlyChange} />}
    </main>
  );
}

/** A move tried on the board, off the game's line. */
type Explored = { san: string; uci: string; fenBefore: string; fenAfter: string; colour: "white" | "black" };

/** The review: board you can play on, evaluation bar, move list with labels, and the engine's top 3 moves. */
export function ReviewView({
  review,
  initialPly = 0,
  liveEnabled = true,
  onPlyChange,
}: {
  review: Review;
  initialPly?: number;
  liveEnabled?: boolean;
  onPlyChange?: (ply: number) => void;
}) {
  const [ply, setPly] = useState(Math.min(initialPly, review.moves.length));
  const [summary, setSummary] = useState<SummaryState>("auto");
  // A new move in the address (typed, or a bookmark of this game) moves the board there too.
  useEffect(() => {
    setPly(Math.min(initialPly, review.moves.length));
  }, [initialPly, review.moves.length]);
  useEffect(() => {
    onPlyChange?.(ply);
  }, [ply, onPlyChange]);
  const [explored, setExplored] = useState<Explored[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const { game, moves, playerErrors } = review;

  const exploring = explored.length > 0;
  const summaryOpen = summaryShown(summary, ply, exploring);
  // Any move, however it was reached (keys, buttons, the board, the address), puts the card back to its
  // usual rule: shown at the start of the game, hidden elsewhere.
  const shownPly = useRef(ply);
  useEffect(() => {
    if (shownPly.current !== ply) setSummary("auto");
    shownPly.current = ply;
  }, [ply]);
  const gameFen = ply > 0 ? moves[ply - 1]!.fenAfter : review.startFen;
  const boardFen = exploring ? explored.at(-1)!.fenAfter : gameFen;
  // The board shows a decision point: `ply` moves played, and the move the game played next from here.
  const move: ReviewedMove | undefined = !exploring ? moves[ply] : undefined;
  const lastPlayed = exploring ? explored.at(-1) : ply > 0 ? moves[ply - 1] : undefined;

  // The engine's top 3 for the position on the board; then the rest of the game, quietly, so stepping is instant.
  const prefetch = useMemo(() => (exploring ? [] : moves.slice(ply + 1).map((m) => m.fenBefore)), [moves, ply, exploring]);
  const top = useLive(liveEnabled ? boardFen : null, prefetch);
  const boardView = top;

  // Stored evaluations from the analysis, so the bar has a value before the engine reports.
  const storedWhite = useMemo(() => {
    const m = new Map<string, Score>([[review.startFen, review.startWhiteScore]]);
    for (const mv of moves) m.set(mv.fenAfter, mv.whiteScoreAfter);
    return m;
  }, [review, moves]);
  const barScore: Score | null = boardView?.whiteScore ?? storedWhite.get(boardFen) ?? null;

  const leaveExplore = useCallback(() => {
    setExplored([]);
    setSelected(null);
    setPromotion(null);
  }, []);
  const go = useCallback(
    (p: number | null) => {
      if (p === null) return;
      leaveExplore();
      setPly(Math.max(0, Math.min(moves.length, p)));
    },
    [moves.length, leaveExplore],
  );

  /** Plays a move on the board: following the game's next move just steps forward; anything else explores. */
  const play = (from: string, to: string, promo?: string): boolean => {
    const chess = new Chess(boardFen);
    let m;
    try {
      m = chess.move({ from, to, promotion: promo });
    } catch {
      return false;
    }
    setSelected(null);
    const gameNext = moves[ply];
    if (!exploring && gameNext && gameNext.uci === m.lan) {
      setPly(ply + 1);
      return true;
    }
    setExplored((xs) => [...xs, { san: m.san, uci: m.lan, fenBefore: boardFen, fenAfter: chess.fen(), colour: m.color === "w" ? "white" : "black" }]);
    return true;
  };

  const needsPromotion = (from: string, to: string) => {
    const piece = new Chess(boardFen).get(from as Square);
    return piece?.type === "p" && (to[1] === "8" || to[1] === "1") && legalTargets(boardFen, from).includes(to);
  };

  const tryMove = (from: string, to: string): boolean => {
    if (needsPromotion(from, to)) {
      setPromotion({ from, to });
      return false;
    }
    return play(from, to);
  };

  const onSquareClick = ({ square }: { square: string }) => {
    if (selected && selected !== square && legalTargets(boardFen, selected).includes(square)) {
      tryMove(selected, square);
      return;
    }
    const piece = new Chess(boardFen).get(square as Square);
    const turn = boardFen.split(" ")[1];
    setSelected(piece && piece.color === turn ? square : null);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      if (exploring) setExplored((xs) => xs.slice(0, -1));
      else go(ply - 1);
    } else if (e.key === "ArrowRight" && !exploring) go(ply + 1);
    else if (e.key === "Escape" && exploring) leaveExplore();
    else return;
    e.preventDefault();
  };

  // Board decorations: the last move faintly; arrows for the move played next (in its label's colour)
  // and the engine's best move (blue).
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastPlayed) {
    squareStyles[lastPlayed.uci.slice(0, 2)] = { background: "var(--board-last-from)" };
    squareStyles[lastPlayed.uci.slice(2, 4)] = { background: "var(--board-last-to)" };
  }
  if (selected) {
    squareStyles[selected] = { background: "var(--board-selected)" };
    for (const t of legalTargets(boardFen, selected)) {
      squareStyles[t] = { ...squareStyles[t], backgroundImage: "radial-gradient(circle, var(--board-target-dot) 22%, transparent 24%)" };
    }
  }
  const arrows: { startSquare: string; endSquare: string; color: string }[] = [];
  const engineBest = boardView?.lines[0]?.move ?? move?.bestMove?.uci;
  if (engineBest && engineBest !== move?.uci) {
    arrows.push({ startSquare: engineBest.slice(0, 2), endSquare: engineBest.slice(2, 4), color: ENGINE_COLOR });
  }
  if (move) arrows.push({ startSquare: move.uci.slice(0, 2), endSquare: move.uci.slice(2, 4), color: LABEL_COLOR[move.label] });

  const next = nextError(playerErrors, ply);
  const prev = previousError(playerErrors, ply);
  const ratingFor = (c: "white" | "black") => (c === game.colour ? game.playerRating : game.opponentRating);

  return (
    <div className="review" tabIndex={0} onKeyDown={onKey}>
      <header className="review-head">
        <div className="review-title">
          <h2>
            You ({game.playerRating}) vs {game.opponent} ({game.opponentRating})
          </h2>
          <button type="button" className="secondary with-icon" aria-pressed={summaryOpen} onClick={() => setSummary(summaryOpen ? "closed" : "open")}>
            <ChartColumn aria-hidden="true" />
            Summary
          </button>
        </div>
        <p className="hint">
          {new Date(game.endTime * 1000).toLocaleDateString(undefined, { dateStyle: "medium" })} · played {game.colour} ·{" "}
          <span className={`result ${game.result}`}>{game.result}</span> ·{" "}
          <a href={game.url} target="_blank" rel="noreferrer">
            Chess.com
          </a>
        </p>
        {review.opening && (
          <p className="opening-line">
            <span aria-hidden>📖</span> {review.opening.name} <span className="hint">({review.opening.eco})</span>
            {review.leftBookAt !== null && (
              <span className="hint">
                {" "}
                · left opening theory at move {moves[review.leftBookAt - 1]!.moveNumber}
                {moves[review.leftBookAt - 1]!.colour === "white" ? "." : "..."} {moves[review.leftBookAt - 1]!.san}
              </span>
            )}
          </p>
        )}
      </header>

      <div className="review-body">
        <div className="board-col">
          <div className="board-row">
            <EvalBar score={barScore} orientation={game.colour} />
            <div className="board">
              <Chessboard
                options={{
                  id: "review-board",
                  position: boardFen,
                  boardOrientation: game.colour,
                  arrows,
                  arrowOptions: ARROW_OPTIONS,
                  squareStyles,
                  lightSquareStyle: { backgroundColor: "var(--board-light)" },
                  darkSquareStyle: { backgroundColor: "var(--board-dark)" },
                  lightSquareNotationStyle: { color: "var(--board-dark)" },
                  darkSquareNotationStyle: { color: "var(--board-light)" },
                  allowDragging: true,
                  allowDrawingArrows: false,
                  animationDurationInMs: reduceMotion() ? 0 : 150,
                  canDragPiece: ({ piece }) => piece.pieceType[0] === boardFen.split(" ")[1],
                  onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare, targetSquare) : false),
                  onSquareClick,
                }}
              />
              {promotion && (
                <PromotionPicker
                  colour={boardFen.split(" ")[1] === "w" ? "w" : "b"}
                  onPick={(p) => {
                    play(promotion.from, promotion.to, p);
                    setPromotion(null);
                  }}
                  onCancel={() => setPromotion(null)}
                />
              )}
            </div>
          </div>
          <div className="controls">
            <IconButton icon={ChevronsLeft} label="Start" onClick={() => go(0)} disabled={!exploring && ply === 0} />
            <IconButton
              icon={ChevronLeft}
              label="Previous move"
              hint="←"
              onClick={() => (exploring ? setExplored((xs) => xs.slice(0, -1)) : go(ply - 1))}
              disabled={!exploring && ply === 0}
            />
            <IconButton icon={ChevronRight} label="Next move" hint="→" onClick={() => go(ply + 1)} disabled={exploring || ply === moves.length} />
            <IconButton icon={ChevronsRight} label="End" onClick={() => go(moves.length)} disabled={!exploring && ply === moves.length} />
            <span className="spacer" />
            <button type="button" className="secondary" onClick={() => go(prev)} disabled={prev === null}>
              ← Previous error
            </button>
            <button type="button" onClick={() => go(next)} disabled={next === null} data-testid="next-error">
              Next error →
            </button>
          </div>
          <p className="hint board-help">Drag a piece (or click a piece, then a square) to try your own move.</p>
          <details className="legend-fold">
            <summary>Colour key</summary>
            <Legend />
          </details>
        </div>

        <div className="coach-panel">
          <EvalGraph startWhiteWin={review.startWhiteWin} moves={moves} position={ply} orientation={game.colour} onSelect={go} />
          {summaryOpen ? (
            <SummaryCard review={review} onStart={() => setSummary("closed")} />
          ) : exploring ? (
            <ExploreDetail
              explored={explored}
              baseLabel={ply === 0 ? "the start" : `${moves[ply - 1]!.moveNumber}${moves[ply - 1]!.colour === "white" ? "." : "..."} ${moves[ply - 1]!.san}`}
              ratingFor={ratingFor}
              storedWhite={storedWhite}
              onBack={leaveExplore}
              onUndo={() => setExplored((xs) => xs.slice(0, -1))}
            />
          ) : (
            <MoveDetail
              gameUrl={game.url}
              move={move}
              prevWhiteWin={ply > 0 ? moves[ply - 1]!.whiteWinAfter : review.startWhiteWin}
              result={game.result}
              leftBook={move !== undefined && move.ply === review.leftBookAt ? review.opening : undefined}
            />
          )}
          <MoveList moves={moves} ply={exploring ? -1 : ply + 1} onSelect={(p) => go(p - 1)} />
          <TopMoves
            view={top}
            title={`Engine's top 3 for ${boardFen.split(" ")[1] === "w" ? "White" : "Black"}`}
            onPlay={(uci) => play(uci.slice(0, 2), uci.slice(2, 4), uci[4])}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The game at a glance, shown before move 1 and from the Summary button: each player's accuracy (with
 * Chess.com's) and how many moves of each label they played.
 */
function SummaryCard({ review, onStart }: { review: Review; onStart: () => void }) {
  const { game, summary } = review;
  const opponentColour = game.colour === "white" ? "black" : "white";
  const players = [
    { who: "You", colour: game.colour },
    { who: game.opponent, colour: opponentColour },
  ] as const;
  return (
    <section className="summary-card" aria-label="Game summary">
      <h3>Summary</h3>
      <table className="summary-accuracy">
        <thead>
          <tr>
            <th />
            <th scope="col">Accuracy</th>
          </tr>
        </thead>
        <tbody>
          {players.map(({ who, colour }) => (
            <tr key={who}>
              <th scope="row">{who}</th>
              <td className="accuracy">
                {summary.accuracy[colour] ?? "–"}
                {summary.chessComAccuracy && (
                  <span className="hint" title="Chess.com's own accuracy for this game">
                    Chess.com {summary.chessComAccuracy[colour]}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="summary-counts">
        <thead>
          <tr>
            <th />
            <th scope="col">You</th>
            <th scope="col">{game.opponent}</th>
          </tr>
        </thead>
        <tbody>
          {LABELS.map((l) => {
            const mine = summary.counts.player[l];
            const theirs = summary.counts.opponent[l];
            return (
              <tr key={l}>
                <th scope="row">
                  <span className={`badge ${l.toLowerCase()}`}>
                    {LABEL_SYMBOL[l]} {l}
                  </span>
                </th>
                <td className={mine === 0 ? "zero" : undefined}>{mine}</td>
                <td className={theirs === 0 ? "zero" : undefined}>{theirs}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" onClick={onStart}>
        Start review
      </button>
    </section>
  );
}

/** Grey shapes in the review's layout while it loads (a .review, so narrow windows stack it the same way). */
export function ReviewPlaceholder() {
  return (
    <div className="review review-placeholder">
      <span className="visually-hidden" role="status">
        Loading the review…
      </span>
      <div className="review-head" aria-hidden="true">
        <span className="placeholder title-placeholder" />
        <span className="placeholder wide" />
      </div>
      <div className="review-body placeholder-layout" aria-hidden="true">
        <div className="board-col">
          <div className="board-row">
            <span className="placeholder eval-placeholder" />
            <span className="placeholder board-placeholder" />
          </div>
        </div>
        <div className="coach-panel">
          <span className="placeholder panel-placeholder" />
          <span className="placeholder panel-placeholder tall" />
        </div>
      </div>
    </div>
  );
}

/** A square button showing only an icon, named for screen readers and in its tooltip. */
function IconButton({
  icon: Icon,
  label,
  hint,
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  /** A keyboard shortcut, shown in the tooltip. */
  hint?: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button type="button" className="secondary icon-button" onClick={onClick} disabled={disabled} aria-label={label} title={hint ? `${label} (${hint})` : label}>
      <Icon aria-hidden="true" />
    </button>
  );
}

/**
 * The Summary card's state: "auto" shows it at the start of the game only (the usual rule after any move);
 * "open" and "closed" are the Player's choice (the Summary button, or "Start review").
 */
export type SummaryState = "auto" | "open" | "closed";

/** Whether the Summary card shows: never over a line being explored. */
export function summaryShown(state: SummaryState, ply: number, exploring: boolean): boolean {
  if (exploring) return false;
  return state === "open" || (state === "auto" && ply === 0);
}

function legalTargets(fen: string, from: string): string[] {
  try {
    return new Chess(fen).moves({ square: from as Square, verbose: true }).map((m) => m.to);
  } catch {
    return [];
  }
}

function EvalBar({ score, orientation }: { score: Score | null; orientation: "white" | "black" }) {
  const white = score ? whiteWin(score) : 50;
  // The bar fills from the Player's side: their share at the bottom.
  const bottomShare = orientation === "white" ? white : 100 - white;
  const text = score ? formatScore(score) : "…";
  const whiteAhead = white >= 50;
  return (
    <div className="eval-bar" role="img" aria-label={`Evaluation ${text}, White ${Math.round(white)}%`}>
      <div className={`eval-fill ${orientation === "white" ? "white" : "black"}`} style={{ height: `${bottomShare}%` }} />
      <span className={`eval-text ${whiteAhead === (orientation === "white") ? "bottom" : "top"}`}>{text}</span>
    </div>
  );
}

/** Colour legend for arrows and labels. */
export function Legend() {
  const swatch = (c: string) => <span className="swatch-arrow" style={{ background: c, color: c }} />;
  return (
    <div className="legend" aria-label="Colour legend">
      <span className="item">
        {swatch(ENGINE_COLOR)}
        <strong>Engine's best move</strong>
      </span>
      {(["Brilliant", "Great"] as const).map((l) => (
        <span key={l} className="item">
          {swatch(LABEL_COLOR[l])}
          {LABEL_SYMBOL[l]} {l}
        </span>
      ))}
      <span className="item">
        {swatch(GOOD_MOVE_COLOR)}
        Good move played <span className="hint">(★ Best · 👍 Excellent · ✓ Good)</span>
      </span>
      {(["Inaccuracy", "Mistake", "Miss", "Blunder"] as const).map((l) => (
        <span key={l} className="item">
          {swatch(LABEL_COLOR[l])}
          {LABEL_SYMBOL[l]} {l}
        </span>
      ))}
      <span className="item">
        {swatch(LABEL_COLOR.Book)}
        {LABEL_SYMBOL.Book} Book <span className="hint">(opening theory)</span>
      </span>
    </div>
  );
}

function MoveDetail({
  gameUrl,
  move,
  prevWhiteWin,
  result,
  leftBook,
}: {
  gameUrl: string;
  move?: ReviewedMove;
  prevWhiteWin: number;
  result: string;
  /** Set on the move that left opening theory: the opening it left (null if never in a named one). */
  leftBook?: { name: string } | null;
}) {
  const explanation = useExplanation(gameUrl, move);
  if (!move) return <div className="move-detail hint">Final position: you {result === "draw" ? "drew" : result === "win" ? "won" : "lost"}. Go back with ◀, or play a move on the board.</div>;
  const who = move.byPlayer ? "Your" : "Opponent's";
  const mine = (w: number) => (move.colour === "white" ? w : 100 - w);
  const before = mine(prevWhiteWin);
  const after = mine(move.whiteWinAfter);
  return (
    <div className="move-detail" aria-live="polite">
      <p className="move-title">
        <span className="hint">{move.byPlayer ? "You played" : "Opponent played"}</span>{" "}
        <strong>
          {move.moveNumber}
          {move.colour === "white" ? "." : "..."} {move.san}
        </strong>{" "}
        <span className={`badge ${move.label.toLowerCase()}`}>
          {LABEL_SYMBOL[move.label]} {move.label}
        </span>
      </p>
      <p>
        {who} win chance: <strong>{Math.round(before)}%</strong> → <strong>{Math.round(after)}%</strong>
        {after < before - 0.5 && <span className="hint"> (−{Math.round(before - after)})</span>}
      </p>
      {move.book && move.opening && <p className="book-note">{move.opening.name}</p>}
      {leftBook !== undefined && (
        <p className="book-note hint">Left opening theory here{leftBook ? ` (after ${leftBook.name})` : ""}.</p>
      )}
      {move.bestMove && (
        <p className="best-move">
          Best was <strong>{move.bestMove.san}</strong> <span className="hint">(blue arrow)</span>
        </p>
      )}
      {move.reason && <ReasonText reason={move.reason} explanation={explanation} />}
    </div>
  );
}

/** Why the Player's move was an error: the local model's wording once it has arrived, the rule-based sentences until then. */
export function ReasonText({ reason, explanation }: { reason: NonNullable<ReviewedMove["reason"]>; explanation: Explanation | null }) {
  if (explanation?.source === "model") return <p className="explanation">{explanation.text}</p>;
  return (
    <ul className="reasons">
      {reason.facts.map((f) => (
        <li key={f.kind}>{f.text}</li>
      ))}
    </ul>
  );
}

/**
 * The model's wording already fetched, by game URL and ply, so stepping back and forth doesn't ask again.
 * Rule-based fallbacks are not kept: the next visit asks again, in case the model has started since.
 */
const explanations = new Map<string, Explanation>();

/** Asks the server to word the Reason for the Player's error at `ply`, when there is one. */
function useExplanation(gameUrl: string, move: ReviewedMove | undefined): Explanation | null {
  const key = move?.reason ? `${gameUrl}#${move.ply}` : null;
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!key || explanations.has(key)) return;
    let cancelled = false;
    fetch(`/api/explanation?url=${encodeURIComponent(gameUrl)}&ply=${move!.ply}`)
      .then((res) => (res.ok ? (res.json() as Promise<Explanation>) : null))
      .then((e) => {
        if (e?.source !== "model") return;
        explanations.set(key, e);
        if (!cancelled) rerender((n) => n + 1);
      })
      .catch(() => {}); // the rule-based sentences stay up
    return () => {
      cancelled = true;
    };
  }, [key]);
  return key ? (explanations.get(key) ?? null) : null;
}

/** The line being explored, with a label for the latest move once the engine has judged both sides of it. */
function ExploreDetail({
  explored,
  baseLabel,
  ratingFor,
  storedWhite,
  onBack,
  onUndo,
}: {
  explored: Explored[];
  baseLabel: string;
  ratingFor: (c: "white" | "black") => number;
  storedWhite: Map<string, Score>;
  onBack: () => void;
  onUndo: () => void;
}) {
  const lastMove = explored.at(-1)!;
  const whiteScore = (fen: string): Score | null => cachedView(fen)?.whiteScore ?? storedWhite.get(fen) ?? null;
  const before = whiteScore(lastMove.fenBefore);
  const after = whiteScore(lastMove.fenAfter);
  const beforeView = cachedView(lastMove.fenBefore);
  let label: Label | null = null;
  if (before && after) {
    const mine = (s: Score) => (lastMove.colour === "white" ? s : flip(s));
    const r = ratingFor(lastMove.colour);
    const lost = Math.max(0, expectedPoints(mine(before), r) - expectedPoints(mine(after), r));
    label = labelFor(lost, beforeView?.lines[0]?.move === lastMove.uci);
  }
  const mineWin = (s: Score | null) => (s ? (lastMove.colour === "white" ? whiteWin(s) : 100 - whiteWin(s)) : null);
  const wb = mineWin(before);
  const wa = mineWin(after);
  return (
    <div className="move-detail exploring" aria-live="polite">
      <p className="explore-head">
        <span className="hint">Your line from {baseLabel}:</span>{" "}
        <button type="button" className="secondary" onClick={onBack}>
          Back to game
        </button>
      </p>
      <p className="explore-line">{explored.map((m) => m.san).join(" ")}</p>
      <p className="move-title">
        <strong>{lastMove.san}</strong>{" "}
        {label ? (
          <span className={`badge ${label.toLowerCase()}`}>
            {LABEL_SYMBOL[label]} {label}
          </span>
        ) : (
          <span className="hint">evaluating…</span>
        )}
        {label && ERROR_LABELS.has(label) && beforeView?.lines[0] && <span className="hint"> · best was {beforeView.lines[0].san}</span>}
      </p>
      {wb !== null && wa !== null && (
        <p>
          {lastMove.colour === "white" ? "White" : "Black"}'s win chance: <strong>{Math.round(wb)}%</strong> → <strong>{Math.round(wa)}%</strong>
        </p>
      )}
      <button type="button" className="link-button" onClick={onUndo}>
        Take back
      </button>
    </div>
  );
}

function TopMoves({ view, title, onPlay }: { view?: LiveView; title: string; onPlay: (uci: string) => void }) {
  return (
    <details className="top-moves">
      <summary>
        {title}
        {view && !view.terminal && (
          <span className="hint" title={`${view.nodes.toLocaleString()} positions searched`}>
            {" "}
            · depth {view.depth}
            {view.done ? "" : " · thinking…"}
          </span>
        )}
      </summary>
      {!view && <p className="hint">Asking the engine…</p>}
      {view?.terminal && <p className="hint">Game over: {view.terminal}.</p>}
      <ol>
        {view?.lines.map((l, i) => (
          <li key={i}>
            <button type="button" className="top-move" onClick={() => onPlay(l.move)} title="Play this move on the board">
              <span className="rank">{i + 1}</span>
              <span className="san">{l.san}</span>
              <span className="win">{Math.round(l.winPercent)}%</span>
              <span className="line">{l.pvSan.slice(1).join(" ")}</span>
            </button>
          </li>
        ))}
      </ol>
    </details>
  );
}

function PromotionPicker({ colour, onPick, onCancel }: { colour: "w" | "b"; onPick: (p: string) => void; onCancel: () => void }) {
  const glyph: Record<string, string> = colour === "w" ? { q: "♕", r: "♖", b: "♗", n: "♘" } : { q: "♛", r: "♜", b: "♝", n: "♞" };
  const name: Record<string, string> = { q: "Queen", r: "Rook", b: "Bishop", n: "Knight" };
  return (
    <div className="promotion" role="dialog" aria-label="Promote to">
      <p>Promote to</p>
      <div>
        {["q", "r", "b", "n"].map((p) => (
          <button key={p} type="button" onClick={() => onPick(p)} title={name[p]} aria-label={name[p]}>
            {glyph[p]}
          </button>
        ))}
      </div>
      <button type="button" className="link-button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function MoveList({ moves, ply, onSelect }: { moves: ReviewedMove[]; ply: number; onSelect: (p: number) => void }) {
  const rows: { n: number; white?: ReviewedMove; black?: ReviewedMove }[] = [];
  for (const m of moves) {
    let row = rows.at(-1);
    if (!row || row.n !== m.moveNumber) rows.push((row = { n: m.moveNumber }));
    row[m.colour] = m;
  }
  const cell = (m?: ReviewedMove) =>
    m ? (
      <button type="button" className={`move ${m.ply === ply ? "current" : ""} ${m.byPlayer ? "mine" : ""}`} onClick={() => onSelect(m.ply)}>
        <span className="san">{m.san}</span>
        <span className={`tag ${m.label.toLowerCase()}`} title={m.opening ? m.opening.name : undefined}>
          <span aria-hidden>{LABEL_SYMBOL[m.label]}</span> {m.label}
        </span>
      </button>
    ) : null;
  return (
    <ol className="move-list">
      {rows.map((r) => (
        <li key={r.n}>
          <span className="num">{r.n}.</span>
          {cell(r.white) ?? <span className="move empty">…</span>}
          {cell(r.black)}
        </li>
      ))}
    </ol>
  );
}
