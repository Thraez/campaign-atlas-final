/** Which of two maps that overlap lies on top: on the ocean and inside a map, the one later in its list. */
import { placementCorners } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { polygonsTouch } from "@/atlas/geometry/polygon";
import { allMaps, needMap, withWorld, type Command } from "./commands";
import { corners } from "./rect";

interface Lying {
  map: MapV2;
  outline: Point[];
}

/** The maps beside each other on the ocean, or in the map this one is in, from bottom to top. */
function beside(set: SourceSet, { parent }: MapV2): Lying[] {
  const maps = allMaps(set).map((m) => m.map);
  if (parent !== undefined) {
    return maps.flatMap((map) =>
      map.parent === parent && map.frame ? [{ map, outline: corners(map.frame) }] : [],
    );
  }
  return set.atlas.onOcean.flatMap((p) => {
    const map = maps.find((m) => m.id === p.map);
    return map ? [{ map, outline: placementCorners(p, map) }] : [];
  });
}

export interface Stacking {
  /** Names of the maps it covers a part of. */
  over: string[];
  /** Names of the maps that cover a part of it. */
  under: string[];
}

export function stackingOf(set: SourceSet, mapId: string): Stacking {
  const all = beside(set, needMap(set, mapId).map);
  const at = all.findIndex((l) => l.map.id === mapId);
  const out: Stacking = { over: [], under: [] };
  all.forEach(({ map, outline }, i) => {
    if (at < 0 || i === at || !polygonsTouch(outline, all[at].outline)) return;
    (i < at ? out.over : out.under).push(map.name);
  });
  return out;
}

/** `item` before the first of the others like it, or after the last. The rest keeps its order. */
function moved<T>(list: readonly T[], item: T, to: "front" | "back", like: (x: T) => boolean): T[] {
  const rest = list.filter((x) => x !== item);
  const first = rest.findIndex(like);
  if (first < 0) return [...list];
  const at = to === "back" ? first : rest.length - [...rest].reverse().findIndex(like);
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

/** Put a map on top of the maps beside it, or under all of them. */
export const stackMap =
  (mapId: string, to: "front" | "back"): Command =>
  (set) => {
    const { map, world } = needMap(set, mapId);
    if (map.parent !== undefined) {
      return withWorld(set, world, (w) => ({
        ...w,
        maps: moved(w.maps, map, to, (m) => m.parent === map.parent),
      }));
    }
    const { onOcean } = set.atlas;
    const own = onOcean.find((p) => p.map === mapId);
    if (!own) return set;
    return { ...set, atlas: { ...set.atlas, onOcean: moved(onOcean, own, to, () => true) } };
  };
