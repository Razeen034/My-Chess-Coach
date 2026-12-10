import { useEffect, useState } from "react";
import type { AnalysisStatus } from "../../server/analysis.ts";

/**
 * Background analysis status, polled once for the whole page however many components watch it: every
 * second while analysing, every 5 s otherwise, and only while something is watching.
 */
let latest: AnalysisStatus | null = null;
const listeners = new Set<(s: AnalysisStatus) => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let polling = false;

async function poll() {
  polling = true;
  try {
    latest = (await (await fetch("/api/analysis")).json()) as AnalysisStatus;
    for (const l of listeners) l(latest);
  } catch {
    // the local server is away; keep the last status and try again
  }
  polling = false;
  timer = listeners.size ? setTimeout(poll, latest?.running ? 1000 : 5000) : null;
}

export function useAnalysisStatus(): AnalysisStatus | null {
  const [status, setStatus] = useState(latest);
  useEffect(() => {
    listeners.add(setStatus);
    if (!timer && !polling) void poll();
    return () => {
      listeners.delete(setStatus);
      if (!listeners.size && timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
  }, []);
  return status;
}
