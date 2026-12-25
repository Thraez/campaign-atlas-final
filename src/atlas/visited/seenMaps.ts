/**
 * Which maps this player has already seen reveal themselves (R-115). Browser-only, never
 * uploaded or shared, one list per campaign (`playerKey`), as `visitedPlaces.ts`.
 * It holds only ids of maps the player's own atlas showed. Where storage is blocked or full,
 * the list lasts as long as the page.
 */
import { playerKey } from "@/lib/playerScope";
import { getStorage } from "@/lib/safeStorage";

const STORAGE_KEY = "atlas-maps-seen-v1";

/** What was added on this page, by storage key: it counts even when it could not be stored. */
const thisPage = new Map<string, Set<string>>();

function stored(): string[] {
  try {
    const parsed: unknown = JSON.parse(getStorage()?.getItem(playerKey(STORAGE_KEY)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export const seenMaps = {
  has(mapId: string): boolean {
    return !!thisPage.get(playerKey(STORAGE_KEY))?.has(mapId) || stored().includes(mapId);
  },
  add(mapId: string): void {
    if (this.has(mapId)) return;
    const key = playerKey(STORAGE_KEY);
    thisPage.set(key, (thisPage.get(key) ?? new Set()).add(mapId));
    try {
      getStorage()?.setItem(key, JSON.stringify([...stored(), mapId]));
    } catch {
      // Full or blocked: it counts for this page.
    }
  },
};

/** @internal Tests only: a new page load. */
export function _newPageForTests(): void {
  thisPage.clear();
}
