/**
 * What an area hides (E6): the things on its map the build drops with it
 * (`resolveCampaign.ts`, rule 9), by the same geometry, so the list the DM
 * reads can't disagree with what players get.
 */
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { groundOn, groundTouches } from "@/atlas/content/ground";
import { frameQuads } from "@/atlas/content/resolveCampaign";
import {
  pathReachesPolygon,
  pointInOrOnPolygon,
  polygonContainsStrictly,
  polygonHasArea,
  polygonsTouch,
} from "@/atlas/geometry/polygon";
import { fogShapeProblem } from "@/atlas/fog/fogShape";
import { routePoints } from "./routePoints";

export interface AreaContents {
  pins: number[];
  /** Maps that sit in this one, at any depth, by id. What sits in a listed map goes with it. */
  maps: string[];
  routes: string[];
  regions: string[];
  sounds: string[];
}

/** Why a drawn area can't be used, or null. */
export const areaProblem = (points: readonly Point[]): string | null => {
  const problem = fogShapeProblem(points);
  if (problem) return `The area ${problem}.`;
  return polygonHasArea(points) ? null : "The area has no size: its outline folds back on itself.";
};

export function areaContents(
  map: MapV2,
  /** Every map: one further in can lie on the area too (R-124). */
  maps: readonly MapV2[],
  area: { id?: string; points: readonly Point[] },
): AreaContents {
  const { points } = area;
  if (areaProblem(points)) {
    return { pins: [], maps: [], routes: [], regions: [], sounds: [] };
  }
  const touches = (other: readonly Point[]) =>
    polygonsTouch(other, points) && !polygonContainsStrictly(other, points);
  const regions = (map.regions ?? [])
    .filter((r) => r.id !== area.id && touches(r.points))
    .map((r) => r.id);
  // A sound that follows an area goes when that area goes.
  const gone = new Set([area.id, ...regions]);
  return {
    pins: (map.pins ?? []).flatMap((p, i) => (pointInOrOnPolygon(p.x, p.y, points) ? [i] : [])),
    maps: mapsOn(map, maps, points, touches),
    routes: (map.routes ?? [])
      .filter((r) => pathReachesPolygon(routePoints(map, r), points))
      .map((r) => r.id),
    regions,
    sounds: (map.sound ?? [])
      .filter((s) => (s.regionId !== undefined ? gone.has(s.regionId) : touches(s.points ?? [])))
      .map((s) => s.id),
  };
}

/** The maps in `map` that lie on the area, the outermost of each branch. */
function mapsOn(
  map: MapV2,
  maps: readonly MapV2[],
  area: readonly Point[],
  touches: (frame: readonly Point[]) => boolean,
): string[] {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const chains = maps.flatMap((m) => {
    const chain = [m];
    for (let at: MapV2 | undefined = m; at && at.id !== map.id;) {
      at = at.parent === undefined ? undefined : byId.get(at.parent);
      if (!at || chain.includes(at)) return []; // not inside this map
      chain.push(at.id === map.id ? map : at);
    }
    return chain.length > 1 ? [chain] : [];
  });
  const on = new Set<string>();
  for (const chain of chains.sort((a, b) => a.length - b.length)) {
    const [m, parent] = chain;
    if (chain.some((x) => on.has(x.id))) continue;
    const ground = groundOn(chain);
    const direct = parent === map && !!m.frame && !!frameQuads(m.frame)?.some(touches);
    if (direct || (ground && groundTouches(ground, area))) on.add(m.id);
  }
  return maps.filter((m) => on.has(m.id)).map((m) => m.id);
}
