/** How much of a picture a drawn shape covers. */
import type { Point } from "@/atlas/content/schema";

/** The part of `shape` on one side of a line: `inside` is how far within a point lies, below 0 is out. */
function cut(shape: Point[], inside: (p: Point) => number): Point[] {
  return shape.flatMap((b, i): Point[] => {
    const a = shape.at(i - 1)!;
    const [da, db] = [inside(a), inside(b)];
    const t = da / (da - db);
    const crossing: Point[] =
      da < 0 !== db < 0 ? [[a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]] : [];
    return db < 0 ? crossing : [...crossing, b];
  });
}

/** The area of `shape` within the square from 0 to 1, so 1 is all of it. */
export function shareCovered(shape: readonly Point[]): number {
  let left = [...shape];
  for (const axis of [0, 1] as const) {
    left = cut(left, (p) => p[axis]);
    left = cut(left, (p) => 1 - p[axis]);
  }
  const twice = left.reduce((sum, [x, y], i) => {
    const [px, py] = left.at(i - 1)!;
    return sum + px * y - x * py;
  }, 0);
  return Math.abs(twice) / 2;
}
