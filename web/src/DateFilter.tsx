import {
  PRESETS,
  endOfDayExclusive,
  fromInputValue,
  presetRange,
  toInputValue,
  type Range,
} from "./dateRange.ts";

/** One row of date controls: presets first, then a custom from/to. Scopes the graph and the game list below. */
export function DateFilter({
  preset,
  range,
  onChange,
}: {
  preset: string;
  range: Range;
  onChange: (preset: string, range: Range) => void;
}) {
  const setCustom = (patch: Range) => onChange("custom", { ...range, ...patch });

  return (
    <div className="filter-row" role="group" aria-label="Date range">
      <div className="presets">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`chip ${preset === p.id ? "selected" : ""}`}
            aria-pressed={preset === p.id}
            onClick={() => onChange(p.id, presetRange(p))}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="custom-range">
        <label>
          <span className="hint">From</span>
          <input
            type="date"
            value={toInputValue(range.from)}
            onChange={(e) => setCustom({ from: fromInputValue(e.target.value) })}
          />
        </label>
        <label>
          <span className="hint">To</span>
          <input
            type="date"
            // `to` is exclusive (next midnight); show the last day included.
            value={toInputValue(range.to === undefined ? undefined : range.to - 86_400)}
            onChange={(e) => {
              const day = fromInputValue(e.target.value);
              setCustom({ to: day === undefined ? undefined : endOfDayExclusive(day) });
            }}
          />
        </label>
      </div>
    </div>
  );
}
