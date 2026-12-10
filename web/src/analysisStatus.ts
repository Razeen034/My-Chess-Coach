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
    publishAnalysisStatus((await (await fetch("/api/analysis")).json()) as AnalysisStatus);
  } catch {
    // the local server is away; keep the last status and try again
  }
  polling = false;
  timer = listeners.size ? setTimeout(poll, latest?.running ? 1000 : 5000) : null;
}

/** Watches the status; returns a function that stops watching. */
export function subscribeAnalysisStatus(listener: (s: AnalysisStatus) => void): () => void {
  listeners.add(listener);
  if (latest) listener(latest);
  if (!timer && !polling) void poll();
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

/** Passes on a status already in hand (an analysis action's reply), so nobody waits for the next poll. */
export function publishAnalysisStatus(status: AnalysisStatus) {
  latest = status;
  for (const l of listeners) l(status);
}

export function useAnalysisStatus(): AnalysisStatus | null {
  const [status, setStatus] = useState(latest);
  useEffect(() => subscribeAnalysisStatus(setStatus), []);
  return status;
}
