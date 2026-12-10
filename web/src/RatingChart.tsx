import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { RatingPoint } from "../../server/games.ts";
import { endOfDayExclusive, startOfDay, type Range } from "./dateRange.ts";

const HEIGHT = 240;
const M = { top: 14, right: 44, bottom: 28, left: 44 };
const DAY = 86_400;

/**
 * The Player's rapid rating over time, as one line. Hover (or arrow keys) shows the game under the
 * crosshair; dragging across the chart selects that date range.
 */
export function RatingChart({
  points,
  range,
  onSelectRange,
}: {
  points: RatingPoint[];
  range: Range;
  onSelectRange: (range: Range) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const [active, setActive] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null);

  const visible = useMemo(
    () =>
      points.filter(
        (p) => (range.from === undefined || p.endTime >= range.from) && (range.to === undefined || p.endTime < range.to),
      ),
    [points, range],
  );

  const scales = useMemo(() => {
    if (visible.length < 2 || width === 0) return null;
    const t0 = range.from ?? visible[0]!.endTime;
    const t1 = Math.max(range.to ?? visible.at(-1)!.endTime, t0 + DAY);
    const ratings = visible.map((p) => p.rating);
    const step = niceStep(Math.max(...ratings) - Math.min(...ratings));
    const r0 = Math.floor(Math.min(...ratings) / step) * step;
    const r1 = Math.max(Math.ceil(Math.max(...ratings) / step) * step, r0 + step);
    const innerW = width - M.left - M.right;
    const innerH = HEIGHT - M.top - M.bottom;
    const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * innerW;
    const y = (r: number) => M.top + (1 - (r - r0) / (r1 - r0)) * innerH;
    const tAt = (px: number) => t0 + ((px - M.left) / innerW) * (t1 - t0);
    const yTicks: number[] = [];
    for (let r = r0; r <= r1; r += step) yTicks.push(r);
    return { x, y, tAt, t0, t1, yTicks, xTicks: timeTicks(t0, t1), innerW, innerH };
  }, [visible, width, range]);

  // Reset the crosshair when the data in view changes.
  useEffect(() => setActive(null), [visible]);

  if (points.length === 0) {
    return <div ref={boxRef} className="chart-empty hint">Your rating graph appears once rated games are imported.</div>;
  }

  const first = visible[0];
  const last = visible.at(-1);
  const peak = visible.reduce<RatingPoint | undefined>((best, p) => (!best || p.rating > best.rating ? p : best), undefined);
  const change = first && last ? last.rating - first.rating : 0;

  const nearest = (px: number) => {
    if (!scales) return null;
    const t = scales.tAt(px);
    let lo = 0;
    let hi = visible.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (visible[mid]!.endTime < t) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && t - visible[lo - 1]!.endTime < visible[lo]!.endTime - t) lo--;
    return lo;
  };
  const localX = (e: PointerEvent) => e.clientX - e.currentTarget.getBoundingClientRect().left;
  const clampX = (px: number) => Math.min(Math.max(px, M.left), width - M.right);

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const px = clampX(localX(e));
    setDrag({ x0: px, x1: px });
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const px = clampX(localX(e));
    if (drag) setDrag({ ...drag, x1: px });
    setActive(nearest(px));
  };
  const onPointerUp = () => {
    if (drag && scales && Math.abs(drag.x1 - drag.x0) > 6) {
      const [a, b] = [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)];
      onSelectRange({
        from: startOfDay(new Date(scales.tAt(a) * 1000)),
        to: endOfDayExclusive(startOfDay(new Date(scales.tAt(b) * 1000))),
      });
    }
    setDrag(null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (visible.length === 0) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowRight") setActive((i) => Math.min((i ?? -1) + step, visible.length - 1));
    else if (e.key === "ArrowLeft") setActive((i) => Math.max((i ?? visible.length) - step, 0));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(visible.length - 1);
    else if (e.key === "Escape") setActive(null);
    else return;
    e.preventDefault();
  };

  const point = active !== null ? visible[active] : undefined;
  const fmtDate = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });

  return (
    <div className="rating-chart">
      <div className="chart-title">
        <h3>Rapid rating</h3>
        {last && (
          <dl className="chart-stats">
            <div>
              <dt>Latest</dt>
              <dd>{last.rating}</dd>
            </div>
            <div>
              <dt>Change</dt>
              <dd>{change > 0 ? `+${change}` : change}</dd>
            </div>
            {peak && (
              <div>
                <dt>Peak</dt>
                <dd>
                  {peak.rating} <span className="hint">{fmtDate(peak.endTime)}</span>
                </dd>
              </div>
            )}
            <div>
              <dt>Rated games</dt>
              <dd>{visible.length.toLocaleString()}</dd>
            </div>
          </dl>
        )}
      </div>

      <div ref={boxRef} className="chart-box">
        {!scales ? (
          <div className="chart-empty hint">Not enough rated games in this date range to draw a graph.</div>
        ) : (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`Rapid rating from ${fmtDate(scales.t0)} to ${fmtDate(scales.t1)}: ${first!.rating} to ${last!.rating}, peak ${peak!.rating}. Use arrow keys to step through games; drag to select dates.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => !drag && setActive(null)}
            onKeyDown={onKeyDown}
          >
            {scales.yTicks.map((r) => (
              <g key={r}>
                <line className="grid" x1={M.left} x2={width - M.right} y1={scales.y(r)} y2={scales.y(r)} />
                <text className="axis" x={M.left - 8} y={scales.y(r)} dy="0.32em" textAnchor="end">
                  {r}
                </text>
              </g>
            ))}
            {scales.xTicks.map((tk) => (
              <text key={tk.t} className="axis" x={scales.x(tk.t)} y={HEIGHT - 8} textAnchor="middle">
                {tk.label}
              </text>
            ))}

            <path className="series" d={linePath(visible, scales.x, scales.y)} />

            {/* Selective direct label: the latest value at the line's end. */}
            <text className="end-label" x={scales.x(last!.endTime) + 6} y={scales.y(last!.rating)} dy="0.32em">
              {last!.rating}
            </text>

            {drag && Math.abs(drag.x1 - drag.x0) > 1 && (
              <rect
                className="brush"
                x={Math.min(drag.x0, drag.x1)}
                y={M.top}
                width={Math.abs(drag.x1 - drag.x0)}
                height={scales.innerH}
              />
            )}

            {point && (
              <g pointerEvents="none">
                <line className="crosshair" x1={scales.x(point.endTime)} x2={scales.x(point.endTime)} y1={M.top} y2={M.top + scales.innerH} />
                <circle className="marker" cx={scales.x(point.endTime)} cy={scales.y(point.rating)} r={5} />
              </g>
            )}
          </svg>
        )}

        {point && scales && (
          <div
            className="tooltip"
            style={{
              left: Math.min(Math.max(scales.x(point.endTime), 70), width - 70),
              top: Math.max(scales.y(point.rating) - 12, 0),
            }}
          >
            <strong>{point.rating}</strong>
            <span>{fmtDate(point.endTime)}</span>
            <span className={`result ${point.result}`}>{point.result}</span>
          </div>
        )}
      </div>
      <p className="hint chart-help">Hover to see each game · drag across the graph to pick dates</p>
    </div>
  );
}

export function useWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function linePath(pts: RatingPoint[], x: (t: number) => number, y: (r: number) => number): string {
  return pts.map((p, i) => `${i ? "L" : "M"}${x(p.endTime).toFixed(1)},${y(p.rating).toFixed(1)}`).join("");
}

/** A rating step giving roughly 3–6 gridlines. */
export function niceStep(span: number): number {
  for (const s of [10, 25, 50, 100, 200, 250, 500]) if (span / s <= 5) return s;
  return 1000;
}

/** Date ticks suited to the span: years, quarters, months or weeks. */
export function timeTicks(t0: number, t1: number): { t: number; label: string }[] {
  const days = (t1 - t0) / DAY;
  const start = new Date(t0 * 1000);
  const ticks: { t: number; label: string }[] = [];
  if (days > 3 * 365) {
    for (let y = start.getFullYear() + 1; ; y++) {
      const t = new Date(y, 0, 1).getTime() / 1000;
      if (t > t1) break;
      ticks.push({ t, label: String(y) });
    }
  } else if (days > 75) {
    const monthStep = days > 2 * 365 ? 6 : days > 365 ? 3 : days > 180 ? 2 : 1;
    let d = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    while (d.getMonth() % monthStep !== 0) d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    for (; d.getTime() / 1000 <= t1; d = new Date(d.getFullYear(), d.getMonth() + monthStep, 1)) {
      const label = d.getMonth() === 0 ? String(d.getFullYear()) : d.toLocaleDateString(undefined, { month: "short" });
      ticks.push({ t: d.getTime() / 1000, label });
    }
  } else {
    const stepDays = days > 21 ? 7 : days > 7 ? 2 : 1;
    for (let t = startOfDay(start) + DAY; t <= t1; t += stepDays * DAY) {
      ticks.push({ t, label: new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" }) });
    }
  }
  return ticks;
}
