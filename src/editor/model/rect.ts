/**
 * A turned rectangle in a view's pixels, as Align drags it: a map on the
 * ocean, or a child map's frame on its parent. `rotation` is degrees,
 * clockwise on screen, about the centre (as `frameOutline` draws it).
 */
import type { Point } from "@/atlas/content/schema";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

function turn([x, y]: Point, degrees: number): Point {
  const c = Math.cos(rad(degrees));
  const s = Math.sin(rad(degrees));
  return [x * c - y * s, x * s + y * c];
}

const normal = (deg: number) => {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
};

export const centre = (r: Rect): Point => [r.x + r.width / 2, r.y + r.height / 2];

function around(c: Point, width: number, height: number, rotation: number): Rect {
  return { x: c[0] - width / 2, y: c[1] - height / 2, width, height, rotation };
}

/** Which way each corner lies from the centre: TL, TR, BR, BL. */
const SIDES: readonly Point[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export function corners(r: Rect): Point[] {
  const c = centre(r);
  return SIDES.map(([sx, sy]) => {
    const [dx, dy] = turn([(sx * r.width) / 2, (sy * r.height) / 2], r.rotation);
    return [c[0] + dx, c[1] + dy];
  });
}

/** Where the turn handle sits: `gap` beyond the middle of the top edge. */
export function turnHandle(r: Rect, gap: number): Point {
  const c = centre(r);
  const [dx, dy] = turn([0, -r.height / 2 - gap], r.rotation);
  return [c[0] + dx, c[1] + dy];
}

export const moveBy = (r: Rect, dx: number, dy: number): Rect => ({
  ...r,
  x: r.x + dx,
  y: r.y + dy,
});

/**
 * Drag a corner to `to`; the opposite corner stays, or with `fromCentre` the
 * centre does. `keepRatio` keeps the proportions.
 */
export function dragCorner(
  r: Rect,
  corner: number,
  to: Point,
  keepRatio: boolean,
  fromCentre = false,
): Rect {
  const c = centre(r);
  const fixed = corners(r)[(corner + 2) % 4];
  const [sx, sy] = SIDES[corner];
  const [ox, oy] = fromCentre ? c : fixed;
  const reach = fromCentre ? 2 : 1;
  const d = turn([(to[0] - ox) * reach, (to[1] - oy) * reach], -r.rotation);
  const least = Math.max(r.width, r.height) * 0.02;
  let w = Math.max(least, d[0] * sx);
  let h = Math.max(least, d[1] * sy);
  if (keepRatio) {
    const k = Math.max(w / r.width, h / r.height);
    w = r.width * k;
    h = r.height * k;
  }
  if (fromCentre) return around(c, w, h, r.rotation);
  const [cx, cy] = turn([(sx * w) / 2, (sy * h) / 2], r.rotation);
  return around([fixed[0] + cx, fixed[1] + cy], w, h, r.rotation);
}

/** Turn the rectangle so its top faces `to`, in 15 degree steps when `snap`. */
export function turnTo(r: Rect, to: Point, snap: boolean): Rect {
  const c = centre(r);
  const deg = (Math.atan2(to[1] - c[1], to[0] - c[0]) * 180) / Math.PI + 90;
  return { ...r, rotation: normal(snap ? Math.round(deg / 15) * 15 : deg) };
}

/** A rectangle drawn from one point to another, with the given proportions. */
export function drawnRect(from: Point, to: Point, ratio: number): Rect {
  const width = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]) * ratio);
  const height = width / ratio;
  return {
    x: to[0] < from[0] ? from[0] - width : from[0],
    y: to[1] < from[1] ? from[1] - height : from[1],
    width,
    height,
    rotation: 0,
  };
}

/**
 * Move, turn and scale the rectangle so that what is at `a1` lands on `b1` and
 * what is at `a2` lands on `b2`. Null when either pair is one point.
 */
export function matchPoints(r: Rect, a1: Point, b1: Point, a2: Point, b2: Point): Rect | null {
  const a: Point = [a2[0] - a1[0], a2[1] - a1[1]];
  const b: Point = [b2[0] - b1[0], b2[1] - b1[1]];
  const la = Math.hypot(...a);
  const lb = Math.hypot(...b);
  if (la < 1e-6 || lb < 1e-6) return null;
  const k = lb / la;
  const deg = ((Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0])) * 180) / Math.PI;
  const c = centre(r);
  const [dx, dy] = turn([(c[0] - a1[0]) * k, (c[1] - a1[1]) * k], deg);
  return around([b1[0] + dx, b1[1] + dy], r.width * k, r.height * k, normal(r.rotation + deg));
}
