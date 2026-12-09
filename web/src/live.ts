import { useEffect, useState } from "react";
import type { LiveView } from "../../server/liveService.ts";

/** Latest view per position (finished or not), shared by every component in the page. */
const views = new Map<string, LiveView>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function cachedView(fen: string): LiveView | undefined {
  return views.get(fen);
}

/** Opens a stream for `fen`; resolves when the search finishes or the stream closes. */
function streamOnce(fen: string, isCancelled: () => boolean): { done: Promise<void>; close: () => void } {
  const es = new EventSource(`/api/live?fen=${encodeURIComponent(fen)}`);
  let close = () => es.close();
  const done = new Promise<void>((resolve) => {
    const finish = () => {
      es.close();
      resolve();
    };
    close = finish;
    es.onmessage = (e) => {
      if (isCancelled()) return finish();
      const view = JSON.parse(e.data) as LiveView;
      views.set(fen, view);
      notify();
      if (view.done) finish();
    };
    es.addEventListener("failure", finish);
    es.onerror = finish; // the server closes the stream when it is done
  });
  return { done, close };
}

/**
 * The engine's live view of a position: top 3 moves and evaluation, improving as the search deepens.
 * Then, if `prefetch` is given, quietly analyses those positions one by one (saved for instant reuse).
 */
export function useLive(fen: string | null, prefetch: string[] = []): LiveView | undefined {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const prefetchKey = prefetch.join("|");
  useEffect(() => {
    if (!fen) return;
    let cancelled = false;
    let current: { close: () => void } | null = null;
    (async () => {
      for (const f of [fen, ...prefetch]) {
        if (cancelled) return;
        if (views.get(f)?.done) continue;
        const s = streamOnce(f, () => cancelled);
        current = s;
        await s.done;
      }
    })();
    return () => {
      cancelled = true;
      current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, prefetchKey]);

  return fen ? views.get(fen) : undefined;
}
