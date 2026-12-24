/** Map scale in the words the DM uses: how wide the whole map is. */
import type { MapScale, Point } from "@/atlas/content/schema";
import { formatDistance, formatTravelTime, hasScale, routeDistancePx } from "@/atlas/map/geometry";

// Shared with the player's map, so both say the same distance.
export { NO_SCALE, hasScale } from "@/atlas/map/geometry";
export const UNITS = ["mi", "km", "ft", "m", "leagues"] as const;

export function distanceText(points: Point[], scale: MapScale): string {
  return formatDistance(routeDistancePx(points), scale);
}

/** The travel time at `speed` units an hour, or null when it can't be known. */
export function travelText(
  points: Point[],
  scale: MapScale,
  speed: number | undefined,
): string | null {
  if (!speed || !hasScale(scale)) return null;
  return formatTravelTime((routeDistancePx(points) * scale.unitsPerPixel) / speed);
}
