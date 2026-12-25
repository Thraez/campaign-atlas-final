import type { MapScale } from "@/atlas/content/schema";
import { formatDistance, hasScale } from "@/atlas/map/geometry";

export function measureDistance(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  scale: MapScale | undefined,
): { distPx: number; label: string } {
  const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const label = hasScale(scale) ? formatDistance(distPx, scale) : `${Math.round(distPx)} px`;
  return { distPx, label };
}
