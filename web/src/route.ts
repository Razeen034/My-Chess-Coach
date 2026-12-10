import { useCallback, useEffect, useState } from "react";

/**
 * Which screen is showing, kept in the address's hash so back and forward work, a reload keeps the place,
 * and a review position can be bookmarked: `#/games`, `#/analysis`, `#/settings`, `#/review/<game>/<move>`.
 * A review's game is its Chess.com URL, encoded; its move is the position's ply (0 = the start).
 */
export type Route =
  | { screen: "games" }
  | { screen: "analysis" }
  | { screen: "settings" }
  | { screen: "review"; url: string; ply: number };

export function parseRoute(hash: string): Route {
  const [screen, ...rest] = hash.replace(/^#\/?/, "").split("/");
  if (screen === "analysis" || screen === "settings") return { screen };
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
 * The current route, following the address. `go` opens a screen as a new history entry; `replace`
 * changes the address in place (used as the review's move changes, so Back returns to the previous screen).
 */
export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const go = useCallback((next: Route) => {
    window.location.hash = routeHash(next);
  }, []);
  const replace = useCallback((next: Route) => {
    window.history.replaceState(null, "", routeHash(next));
    setRoute(next);
  }, []);
  return { route, go, replace };
}
