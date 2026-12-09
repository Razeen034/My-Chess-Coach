/** A date window in seconds since epoch: `from` inclusive, `to` exclusive. Undefined ends are open. */
export type Range = { from?: number; to?: number };

export type Preset = { id: string; label: string; days?: number };

export const PRESETS: Preset[] = [
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "1y", label: "Last year", days: 365 },
  { id: "all", label: "All time" },
];

const DAY = 86_400;

/** Local midnight at the start of `date`, in seconds. */
export function startOfDay(date: Date): number {
  return Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 1000);
}

export function presetRange(preset: Preset, now = new Date()): Range {
  if (!preset.days) return {};
  return { from: startOfDay(now) - (preset.days - 1) * DAY };
}

/** "2026-12-09" (an <input type=date> value) ↔ local-midnight seconds. */
export function fromInputValue(value: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return undefined;
  return startOfDay(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function toInputValue(seconds: number | undefined): string {
  if (seconds === undefined) return "";
  const d = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The custom "to" date is inclusive for the Player, so the range ends at the next midnight. */
export const endOfDayExclusive = (dayStart: number) => dayStart + DAY;

export function rangeQuery(range: Range): string {
  const q = new URLSearchParams();
  if (range.from !== undefined) q.set("from", String(range.from));
  if (range.to !== undefined) q.set("to", String(range.to));
  return q.toString();
}
