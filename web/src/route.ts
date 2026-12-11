import { useCallback, useEffect, useState } from "react";

/**
 * Which screen is showing, kept in the address's hash so back and forward work, a reload keeps the place,
 * and a review position can be bookmarked: `#/games`, `#/training`, `#/analysis`, `#/settings`, `#/review/<game>/<move>`.
 * A review's game is its Chess.com URL, encoded; its move is the position's ply (0 = the start).
 */
export type Route =
  | { screen: "games" }
  | { screen: "training" }
  | { screen: "analysis" }
  | { screen: "settings" }
  | { screen: "review"; url: string; ply: number };

export function parseRoute(hash: string): Route {
  const [screen, ...rest] = hash.replace(/^#\/?/, "").split("/");
  if (screen === "training" || screen === "analysis" || screen === "settings") return { screen };
  if (screen === "review" && rest[0]) {
    let url: string;
    try {
      url = decodeURIComponent(rest[0]);
    } catch {
      return { screen: "games" };
    }
    const ply = /^\d+$/.test(rest[1] ?? "") ? Number(rest[1]) : 0;
    return { screen: "review", url, ply };
  }
  return { screen: "games" };
}

export function routeHash(route: Route): string {
  return route.screen === "review" ? `#/review/${encodeURIComponent(route.url)}/${route.ply}` : `#/${route.screen}`;
}

/**
 * The current route, following the address.
 * - `go` opens a screen as a new history entry, marked as opened from within the app.
 * - `replace` changes the address in place (as the review's move changes), keeping that mark.
 * - `back` returns to the previous screen: a browser Back when the app opened this one, so history doesn't
 *   grow a loop, or `fallback` in place when the page was opened at this address (a bookmark or reload).
 */
export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    window.addEventListener("popstate", onChange);
    return () => {
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener("popstate", onChange);
    };
  }, []);
  const go = useCallback((next: Route) => {
    window.history.pushState({ openedInApp: true }, "", routeHash(next));
    setRoute(next);
  }, []);
  const replace = useCallback((next: Route) => {
    window.history.replaceState(window.history.state, "", routeHash(next));
    setRoute(next);
  }, []);
  const back = useCallback(
    (fallback: Route) => {
      if ((window.history.state as { openedInApp?: boolean } | null)?.openedInApp) window.history.back();
      else replace(fallback);
    },
    [replace],
  );
  return { route, go, replace, back };
}
