/** Map scale in the words the DM uses: how wide the whole map is. */
import type { MapScale, Point } from "@/atlas/content/schema";
import { formatTravelTime, routeDistancePx } from "@/atlas/map/geometry";

/** What a map whose scale is left for later gets (ADR-0006, question 5). */
export const NO_SCALE: MapScale = { unitsPerPixel: 1, unitLabel: "px" };
export const UNITS = ["mi", "km", "ft", "m", "leagues"] as const;

export const hasScale = (s: MapScale) => s.unitLabel !== NO_SCALE.unitLabel;

const tidy = (n: number) => (n >= 100 ? String(Math.round(n)) : String(Number(n.toPrecision(3))));

export function distanceText(points: Point[], scale: MapScale): string {
  return `${tidy(routeDistancePx(points) * scale.unitsPerPixel)} ${scale.unitLabel}`;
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
