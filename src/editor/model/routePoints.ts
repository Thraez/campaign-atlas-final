import type { Point } from "@/atlas/content/schema";
import type { MapV2, RouteV2 } from "@/atlas/content/schemaV2";

/** A route's points; a stop at a note's pin is that pin's place. */
export function routePoints(map: MapV2, route: RouteV2): Point[] {
  return route.waypoints.flatMap((w) => {
    if (Array.isArray(w)) return [w];
    const pin = map.pins?.find((p) => p.note === w.entityId);
    return pin ? [[pin.x, pin.y] as Point] : [];
  });
}
