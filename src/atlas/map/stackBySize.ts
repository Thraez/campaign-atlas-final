import type { Point } from "@/atlas/content/schema";

const areaOf = (points: readonly Point[]) =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      return sum + x * ny - nx * y;
    }, 0) / 2,
  );

/**
 * Put an area's shape under the frames of the maps inside, so those can still
 * be entered, and the largest area lowest, so one inside another can be picked.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
export function stackBySize(path: Element, points: readonly Point[]) {
  const size = areaOf(points);
  const larger = [...(path.parentElement?.children ?? [])].filter(
    (p) => p !== path && Number(p.getAttribute("data-area-size") ?? 0) > size,
  );
  path.setAttribute("data-area-size", String(size));
  if (larger.length) larger[larger.length - 1].after(path);
  else path.parentElement?.prepend(path);
}
