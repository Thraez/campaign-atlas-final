/**
 * What an area hides (E6): the things on its map, and on the maps in it, the build drops with it
 * (`resolveCampaign.ts`, rule 9), by the same geometry, so the list the DM
 * reads can't disagree with what players get.
 */
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { groundOn, groundTouches, placesOn } from "@/atlas/content/ground";
import { frameQuads } from "@/atlas/geometry/mapPlace";
import {
  pathReachesPolygon,
  pointInOrOnPolygon,
  polygonContainsStrictly,
  polygonHasArea,
  polygonsTouch,
} from "@/atlas/geometry/polygon";
import { fogShapeProblem } from "@/atlas/fog/fogShape";
import { routePoints } from "./routePoints";

/** Things on one map: pins by their place in its list, the others by id. */
export interface MapItems {
  pins: number[];
  routes: string[];
  regions: string[];
  sounds: string[];
}

export interface AreaContents extends MapItems {
  /** Maps that sit in this one, at any depth, by id. What sits in a listed map goes with it. */
  maps: string[];
  /** What lies on the area from the other maps in this one, at any depth (R-124). */
  further: (MapItems & { map: string })[];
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
    return { pins: [], maps: [], routes: [], regions: [], sounds: [], further: [] };
  }
  const touches = (other: readonly Point[]) =>
    polygonsTouch(other, points) && !polygonContainsStrictly(other, points);
  const chains = chainsIn(map, maps);
  const on = mapsOn(map, chains, points, touches);
  return {
    ...itemsOn(map, area.id, {
      pin: ([x, y]) => pointInOrOnPolygon(x, y, points),
      path: (path) => pathReachesPolygon(path, points),
      area: touches,
    }),
    maps: maps.filter((m) => on.has(m.id)).map((m) => m.id),
    further: chains.flatMap((chain) => {
      if (chain.some((m) => on.has(m.id)) || !chain.slice(0, -1).every((m) => framed(m))) return [];
      const [m] = chain;
      const places = placesOn(chain);
      const items = itemsOn(m, undefined, {
        pin: (at) =>
          places.some(({ path }) => {
            const [[x, y]] = path([at]) as Point[];
            return pointInOrOnPolygon(x, y, points);
          }),
        path: (path) => places.some((p) => pathReachesPolygon(p.path(path) as Point[], points)),
        area: (shape) => places.some((p) => touches(p.area(shape) as Point[])),
      });
      return Object.values(items).some((list) => list.length > 0) ? [{ map: m.id, ...items }] : [];
    }),
  };
}

const framed = (m: MapV2) => !!m.frame && frameQuads(m.frame) !== null;

/** What of a map lies on the area, by these tests. `area`: its own id, when it is on this map. */
function itemsOn(
  map: MapV2,
  area: string | undefined,
  on: {
    pin: (at: Point) => boolean;
    path: (points: Point[]) => boolean;
    area: (points: readonly Point[]) => boolean;
  },
): MapItems {
  const regions = (map.regions ?? [])
    .filter((r) => r.id !== area && on.area(r.points))
    .map((r) => r.id);
  // A sound that follows an area goes when that area goes.
  const gone = new Set([area, ...regions]);
  return {
    pins: (map.pins ?? []).flatMap((p, i) => (on.pin([p.x, p.y]) ? [i] : [])),
    routes: (map.routes ?? []).filter((r) => on.path(routePoints(map, r))).map((r) => r.id),
    regions,
    sounds: (map.sound ?? [])
      .filter((s) => (s.regionId !== undefined ? gone.has(s.regionId) : on.area(s.points ?? [])))
      .map((s) => s.id),
  };
}

/** Each map inside `map`, with the maps from it up to `map`; the shortest way first. */
function chainsIn(map: MapV2, maps: readonly MapV2[]): MapV2[][] {
  const byId = new Map(maps.map((m) => [m.id, m]));
  return maps
    .flatMap((m) => {
      const chain = [m];
      for (let at: MapV2 | undefined = m; at && at.id !== map.id;) {
        at = at.parent === undefined ? undefined : byId.get(at.parent);
        if (!at || chain.includes(at)) return []; // not inside this map
        chain.push(at.id === map.id ? map : at);
      }
      return chain.length > 1 ? [chain] : [];
    })
    .sort((a, b) => a.length - b.length);
}

/** The maps in `map` that lie on the area, the outermost of each branch. */
function mapsOn(
  map: MapV2,
  chains: readonly MapV2[][],
  area: readonly Point[],
  touches: (frame: readonly Point[]) => boolean,
): Set<string> {
  const on = new Set<string>();
  for (const chain of chains) {
    const [m, parent] = chain;
    if (chain.some((x) => on.has(x.id))) continue;
    const ground = groundOn(chain);
    const direct = parent === map && !!m.frame && !!frameQuads(m.frame)?.some(touches);
    if (direct || (ground && groundTouches(ground, area))) on.add(m.id);
  }
  return on;
}
