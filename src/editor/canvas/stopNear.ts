import L from "leaflet";
import { toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Stop } from "../model/mapEdits";

/** The stop whose pin is under this point of the screen: the pin is drawn above its place. */
export function stopNear(
  leaflet: L.Map,
  height: number,
  stops: readonly Stop[],
  at: L.Point,
): Stop | undefined {
  const near = stops
    .map((stop) => {
      const p = leaflet.latLngToContainerPoint(toLatLng(height, stop.at));
      const [dx, dy] = [Math.abs(at.x - p.x), at.y - p.y];
      return { stop, hit: dx <= 13 && dy <= 10 && dy >= -24, far: Math.hypot(dx, dy) };
    })
    .filter((s) => s.hit)
    .sort((a, b) => a.far - b.far);
  return near[0]?.stop;
}
