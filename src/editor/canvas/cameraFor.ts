import type { CanvasCamera } from "@/atlas/canvas/AtlasCanvas";
import type { Point } from "@/atlas/content/schema";
import { boundsOf } from "../model/shift";

interface Size {
  width: number;
  height: number;
}

/** A place is shown at least this close. */
const NEAR = -1;
const CLOSEST = 2;

/** Nearest to `at` that shows no more beyond the map's edge than it has to. */
const within = (at: number, size: number, seen: number) =>
  seen >= size ? size / 2 : Math.min(Math.max(at, seen / 2), size - seen / 2);

/** The canvas on these points with room around them; on a single one, no further out than now. */
export function cameraFor(
  points: readonly Point[],
  map: Size,
  now: CanvasCamera,
  screen: HTMLElement | null,
): CanvasCamera {
  const { x, y, width, height } = boundsOf(points);
  const [w, h] = [screen?.clientWidth || 1000, screen?.clientHeight || 700];
  const zoom =
    width === 0 && height === 0
      ? Math.max(NEAR, now === "fit" ? NEAR : now.zoom)
      : Math.min(CLOSEST, Math.log2(Math.min(w / (width || 1), h / (height || 1)) / 1.5));
  const k = 2 ** zoom;
  const center: Point = [
    within(x + width / 2, map.width, w / k),
    within(y + height / 2, map.height, h / k),
  ];
  return { center, zoom };
}
