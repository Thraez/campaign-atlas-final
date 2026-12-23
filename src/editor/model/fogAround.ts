/** Fog shapes made from what is already on a map (R-66). */
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { strokeShape } from "./fog";
import { routePoints } from "./routePoints";

export type FogTarget =
  { kind: "pin"; index: number } | { kind: "region"; id: string } | { kind: "route"; id: string };

/** A little over an area's edge: an area whose very edge is under fog doesn't show. */
const MARGIN = 2;

/** `radius`: how far around a pin and to each side of a route. */
export function shapeAround(map: MapV2, target: FogTarget, radius: number): Point[][] {
  if (target.kind === "pin") {
    const pin = map.pins?.[target.index];
    return pin ? strokeShape([[pin.x, pin.y]], radius) : [];
  }
  if (target.kind === "route") {
    const route = map.routes?.find((r) => r.id === target.id);
    return route ? strokeShape(routePoints(map, route), radius) : [];
  }
  const points = map.regions?.find((r) => r.id === target.id)?.points;
  return points ? [points, ...strokeShape([...points, points[0]], MARGIN)] : [];
}
