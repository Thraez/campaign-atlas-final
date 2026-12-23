import { useCallback, useEffect, useState } from "react";
import { subscribePlayerScope } from "@/lib/playerScope";
import { loadVisited, markVisited } from "./visitedPlaces";

export interface VisitedApi {
  visited: Set<string>;
  mark: (entityId: string) => void;
}

/** Reactive wrapper over the visited-places store. Reads on mount, and again when
 *  the loaded atlas names its campaign (each campaign has its own set). */
export function useVisitedPlaces(): VisitedApi {
  const [visited, setVisited] = useState<Set<string>>(() => loadVisited());
  useEffect(() => {
    setVisited(loadVisited());
    return subscribePlayerScope(() => setVisited(loadVisited()));
  }, []);
  const mark = useCallback((entityId: string) => {
    if (!entityId) return;
    markVisited(entityId);
    setVisited((prev) => {
      if (prev.has(entityId)) return prev;
      const next = new Set(prev);
      next.add(entityId);
      return next;
    });
  }, []);
  return { visited, mark };
}
