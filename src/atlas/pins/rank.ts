/**
 * How big a pin is on the map (R-123): a better rank shows from further out, and its name goes
 * before the others. It comes from the pin's `priority` (0 to 10), which the DM can pick; without
 * one from its kind, a step up when the pin leads to a map.
 *
 * Worked out in the browser from the loaded atlas, never at build time: a pin made larger by a map
 * this player doesn't have would give that map away.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import type { AtlasProject, MapPlacement } from "../content/schema";
import { noteOfMap } from "../story/inside";
import { resolvePinStyle, type PinOverride } from "./presets";

export type Rank = "big" | "medium" | "small";

/** The lowest priority of a rank. */
const FROM = { big: 7, medium: 4 };

/** What a picked rank is saved as. */
export const RANK_PRIORITY: Record<Rank, number> = { big: 9, medium: 5, small: 2 };

export const rankOf = (priority: number): Rank =>
  priority >= FROM.big ? "big" : priority >= FROM.medium ? "medium" : "small";

/** A pin's priority. What the DM picked is never raised. */
export function pinPriority(
  type: string | undefined,
  override: PinOverride | null | undefined,
  leadsToMap: boolean,
): number {
  const { priority } = resolvePinStyle(type, override);
  if (override?.priority !== undefined || !leadsToMap || priority >= FROM.big) return priority;
  return priority >= FROM.medium ? FROM.big : FROM.medium;
}

/** Tells which pins lead to another map of this atlas: they open one, or their note is that map's own. */
export function pinsToMaps(
  project: Pick<AtlasProject, "maps" | "entities" | "placements">,
): (pin: Pick<MapPlacement, "entityId" | "mapId" | "opensMapId">) => boolean {
  const ids = new Set(project.maps.map((m) => m.id));
  const byNote = new Map<string, Set<string>>();
  for (const map of project.maps) {
    const note = noteOfMap(project, map)?.id;
    if (note !== undefined) byNote.set(note, (byNote.get(note) ?? new Set()).add(map.id));
  }
  return ({ entityId, mapId, opensMapId }) =>
    (opensMapId !== undefined && opensMapId !== mapId && ids.has(opensMapId)) ||
    [...(byNote.get(entityId) ?? [])].some((id) => id !== mapId);
}
