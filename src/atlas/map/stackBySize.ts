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
 * `scale`: what makes the areas of several maps compare.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
export function stackBySize(path: Element, points: readonly Point[], scale = 1) {
  const size = areaOf(points) * scale ** 2;
  const larger = [...(path.parentElement?.children ?? [])].filter(
    (p) => p !== path && Number(p.getAttribute("data-area-size") ?? 0) > size,
  );
  path.setAttribute("data-area-size", String(size));
  if (larger.length) larger[larger.length - 1].after(path);
  else path.parentElement?.prepend(path);
}

/** Put the frames of maps, lowest first, right over the areas and under every other shape. */
export function stackOverAreas(frames: readonly Element[]) {
  const parent = frames[0]?.parentElement;
  if (!parent) return;
  let below: Element | null =
    [...parent.querySelectorAll(":scope > [data-area-size]")].pop() ?? null;
  for (const frame of frames) {
    const next: Element | null = below ? below.nextElementSibling : parent.firstElementChild;
    // One in its place is left alone: an element that moves loses the focus.
    if (next !== frame) parent.insertBefore(frame, next);
    below = frame;
  }
}
