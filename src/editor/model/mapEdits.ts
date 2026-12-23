/** Changes to one route's points and stops, and copies of routes and areas, as commands (`commands.ts`). */
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RouteV2, WaypointV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import {
  CommandError,
  needMap,
  perCampaign,
  roundPoint,
  withMap,
  withRoute,
  type Command,
} from "./commands";
import { shift } from "./shift";
import { campaignVerdicts } from "./verdicts";

/** A pin a route can stop at. A stop names a note, and means its first pin on the map. */
export interface Stop {
  note: string;
  index: number;
  at: Point;
}

export const stopsOf = (map: MapV2): Stop[] =>
  (map.pins ?? []).flatMap((p, index, all) =>
    all.findIndex((q) => q.note === p.note) === index
      ? [{ note: p.note, index, at: [p.x, p.y] as Point }]
      : [],
  );

const tidy = (w: WaypointV2): WaypointV2 => (Array.isArray(w) ? roundPoint(w) : w);

const changePoints =
  (mapId: string, routeId: string, change: (points: WaypointV2[]) => WaypointV2[]): Command =>
  (set) =>
    withRoute(set, mapId, routeId, (r) => {
      const waypoints = change(r.waypoints);
      if (waypoints.length < 2) throw new CommandError("A route needs at least 2 points.");
      return { ...r, waypoints };
    });

/** Move a point, or make it stop at a note's pin. */
export const setWaypoint = (mapId: string, routeId: string, index: number, to: WaypointV2) =>
  changePoints(mapId, routeId, (ws) => ws.map((w, i) => (i === index ? tidy(to) : w)));

/** Put a point in after the one at `index`. */
export const insertWaypoint = (mapId: string, routeId: string, index: number, w: WaypointV2) =>
  changePoints(mapId, routeId, (ws) => [
    ...ws.slice(0, index + 1),
    tidy(w),
    ...ws.slice(index + 1),
  ]);

export const removeWaypoint = (mapId: string, routeId: string, index: number) =>
  changePoints(mapId, routeId, (ws) => ws.filter((_, i) => i !== index));

const stopNotes = (r: RouteV2 | undefined) =>
  new Set((r?.waypoints ?? []).flatMap((w) => (Array.isArray(w) ? [] : [w.entityId])));

/**
 * A change to a route's points that never shows the route by accident. A stop
 * at a pin players don't get hides the route from them, so when a change takes
 * such a stop away, the route becomes DM only for the campaigns that would now
 * see it. Worked out by the build's own rules on the set as it is.
 */
export const keepingHidden =
  (notes: readonly EditorNote[], mapId: string, routeId: string, change: Command): Command =>
  (set) => {
    const route = (s: SourceSet) => needMap(s, mapId).map.routes?.find((r) => r.id === routeId);
    const next = change(set);
    const left = stopNotes(route(next));
    if ([...stopNotes(route(set))].every((n) => left.has(n))) return next;
    return next.atlas.campaigns.reduce((s, c) => {
      const shows =
        campaignVerdicts(set, notes, c).route(mapId, routeId) !== null &&
        campaignVerdicts(next, notes, c).route(mapId, routeId) === null;
      return shows
        ? withRoute(s, mapId, routeId, (r) => ({
            ...r,
            visibility: perCampaign(s, r.visibility, c, "dm"),
          }))
        : s;
    }, next);
  };

/** How far a copy lies from what it was copied from, as a share of the map. */
const COPY_GAP = 0.03;

function besideIt(points: readonly Point[], map: MapV2): Point[] {
  const gap = Math.max(map.width, map.height) * COPY_GAP;
  const there = shift(points, [gap, gap], map);
  const same = there.every((p, i) => p[0] === points[i][0] && p[1] === points[i][1]);
  return same ? shift(points, [-gap, -gap], map) : there;
}

/** A copy of an area, beside it. DM only: like a new area, it hides what is inside it. */
export const copyRegion =
  (mapId: string, regionId: string, id: string): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    const old = map.regions?.find((r) => r.id === regionId);
    if (!old) throw new CommandError("That area is gone.");
    const copy = {
      ...old,
      id,
      name: `${old.name} copy`,
      points: besideIt(old.points, map),
      visibility: "dm" as const,
    };
    return withMap(set, mapId, (m) => ({ ...m, regions: [...m.regions!, copy] }));
  };

/** A copy of a route, beside it. Its stops stay at their pins. DM only. */
export const copyRoute =
  (mapId: string, routeId: string, id: string): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    const old = map.routes?.find((r) => r.id === routeId);
    if (!old) throw new CommandError("That route is gone.");
    const free = old.waypoints.filter((w): w is Point => Array.isArray(w));
    const moved = free.length > 0 ? besideIt(free, map) : [];
    const copy = {
      ...old,
      id,
      name: `${old.name} copy`,
      waypoints: old.waypoints.map((w) => (Array.isArray(w) ? moved.shift()! : w)),
      visibility: "dm" as const,
    };
    return withMap(set, mapId, (m) => ({ ...m, routes: [...m.routes!, copy] }));
  };
