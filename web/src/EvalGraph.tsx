import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { ReviewedMove } from "../../server/review.ts";
import type { Label } from "../../server/classify.ts";
import { LABEL_COLOR } from "./colors.ts";
import { useWidth } from "./RatingChart.tsx";

const HEIGHT = 110;
const PAD = { x: 6, y: 6 };

/** The Player's moves worth a marker on the graph: their good finds and their errors. */
const MARKED: ReadonlySet<Label> = new Set(["Brilliant", "Great", "Inaccuracy", "Mistake", "Miss", "Blunder"]);

/**
 * White's win chance across the whole game, drawn like the evaluation bar over time: the Player's side
 * fills from the bottom. Point i is the position after i moves. Markers show the Player's errors and good
 * finds in their label colours; a line marks the board's position. Hover for the move, click to go there.
 */
export function EvalGraph({
  startWhiteWin,
  moves,
  position,
  orientation,
  onSelect,
  height = HEIGHT,
}: {
  startWhiteWin: number;
  moves: ReviewedMove[];
  /** The board's position: moves played so far. */
  position: number;
  orientation: "white" | "black";
  onSelect: (position: number) => void;
  /** Pixel height; a thin strip in Game Review's coach panel. */
  height?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const [hover, setHover] = useState<number | null>(null);

  const wins = [startWhiteWin, ...moves.map((m) => m.whiteWinAfter)];
  const n = wins.length - 1;
  const innerW = Math.max(1, width - 2 * PAD.x);
  const innerH = height - 2 * PAD.y;
  const x = (i: number) => PAD.x + (n === 0 ? 0 : (i / n) * innerW);
  // The Player's side at the bottom, as on the evaluation bar.
  const mine = (w: number) => (orientation === "white" ? w : 100 - w);
  const y = (w: number) => PAD.y + (1 - mine(w) / 100) * innerH;

  const edge = wins.map((w, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(w).toFixed(1)}`).join("");
  const area = `${edge}L${x(n).toFixed(1)},${height - PAD.y}L${x(0).toFixed(1)},${height - PAD.y}Z`;

  const nearest = (px: number) => Math.min(n, Math.max(0, Math.round(((px - PAD.x) / innerW) * n)));
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) =>
    setHover(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") onSelect(Math.min(n, position + 1));
    else if (e.key === "ArrowLeft") onSelect(Math.max(0, position - 1));
    else return;
    e.preventDefault();
    e.stopPropagation(); // the review handles arrows too
  };

  const shown = hover ?? null;
  const shownMove = shown !== null && shown > 0 ? moves[shown - 1] : undefined;
  const whiteText = (w: number) => `White ${Math.round(w)}%`;

  return (
    <div className="eval-graph">
      <div ref={boxRef} className="chart-box">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            tabIndex={0}
            aria-label={`Evaluation graph: ${whiteText(wins[position] ?? 50)} at the board's position. Left and right arrow keys step through the game.`}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            onClick={() => hover !== null && onSelect(hover)}
            onKeyDown={onKeyDown}
          >
            <rect x={PAD.x} y={PAD.y} width={innerW} height={innerH} rx={4} className={`eval-graph-bg ${orientation}`} />
            <path d={area} className={`eval-graph-area ${orientation}`} />
            <line x1={PAD.x} x2={PAD.x + innerW} y1={y(50)} y2={y(50)} className="eval-graph-mid" />
            <line x1={x(position)} x2={x(position)} y1={PAD.y} y2={height - PAD.y} className="eval-graph-now" />
            {shown !== null && <line x1={x(shown)} x2={x(shown)} y1={PAD.y} y2={height - PAD.y} className="eval-graph-hover" />}
            {moves.map((m) =>
              m.byPlayer && MARKED.has(m.label) ? (
                <circle
                  key={m.ply}
                  cx={x(m.ply)}
                  cy={y(m.whiteWinAfter)}
                  r={5}
                  fill={LABEL_COLOR[m.label]}
                  className="eval-graph-marker"
                >
                  <title>{`${m.moveNumber}${m.colour === "white" ? "." : "..."} ${m.san}: ${m.label}`}</title>
                </circle>
              ) : null,
            )}
          </svg>
        )}
        {shown !== null && width > 0 && (
          <div className="tooltip" style={{ left: x(shown), top: 0 }}>
            <span>
              {shownMove ? (
                <>
                  {shownMove.moveNumber}
                  {shownMove.colour === "white" ? "." : "..."} {shownMove.san}{" "}
                  <span className="hint">{shownMove.label}</span>
                </>
              ) : (
                "Start"
              )}
            </span>
            <strong>{whiteText(wins[shown]!)}</strong>
          </div>
        )}
      </div>
    </div>
  );
}
