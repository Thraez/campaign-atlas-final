/** Moving a whole shape without losing it off the map. */
import type { Point } from "@/atlas/content/schema";
import { roundPoint } from "./commands";

interface Size {
  width: number;
  height: number;
}

export interface Bounds extends Size {
  x: number;
  y: number;
}

export function boundsOf(points: readonly Point[]): Bounds {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** How far it may go: to the map's edge, or no further out than it is already. */
const clamp = (by: number, from: number, length: number, size: number) =>
  Math.min(Math.max(by, Math.min(0, -from)), Math.max(0, size - from - length));

/** The shape moved by `by`, all of it kept on the map. */
export function shift(points: readonly Point[], by: Point, size: Size): Point[] {
  const b = boundsOf(points);
  const dx = clamp(by[0], b.x, b.width, size.width);
  const dy = clamp(by[1], b.y, b.height, size.height);
  return points.map(([x, y]) => roundPoint([x + dx, y + dy]));
}
