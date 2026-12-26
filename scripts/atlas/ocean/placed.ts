/** Engine 2: pictures on a canvas, and how near their coasts are to a spot on it. */
import { farAt, type Shore } from "./shore";

/** A flat change of place: x' = a x + c y + e, y' = b x + d y + f. */
export type Move = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface PlacedShore {
  shore: Shore;
  /** Where the picture's top left, top right and bottom left corners lie on the canvas. */
  corners: [[number, number], [number, number], [number, number]];
}

/** From the picture's own thousandths to the canvas. */
export function toCanvas({ shore, corners: [o, r, d] }: PlacedShore): Move {
  return [
    (r[0] - o[0]) / shore.width,
    (r[1] - o[1]) / shore.width,
    (d[0] - o[0]) / shore.height,
    (d[1] - o[1]) / shore.height,
    o[0],
    o[1],
  ];
}

export function backwards([a, b, c, d, e, f]: Move): Move {
  const k = 1 / (a * d - b * c);
  return [d * k, -b * k, -c * k, a * k, (c * f - d * e) * k, (b * e - a * f) * k];
}

/** First `first`, then `then`. */
export const after = (first: Move, then: Move): Move => [
  then[0] * first[0] + then[2] * first[1],
  then[1] * first[0] + then[3] * first[1],
  then[0] * first[2] + then[2] * first[3],
  then[1] * first[2] + then[3] * first[3],
  then[0] * first[4] + then[2] * first[5] + then[4],
  then[1] * first[4] + then[3] * first[5] + then[5],
];

export const moved = (m: Move, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** The canvas's length for one thousandth of the picture. */
export const unitOf = (m: Move) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What the picture's coasts can colour, on the canvas: them and their reach, never its frame. */
export function reachOf(p: PlacedShore): Box | null {
  const { far, box } = p.shore;
  if (!far) return null;
  const m = toCanvas(p);
  const out: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const x of [box.x0 - far.pad, box.x1 + far.pad]) {
    for (const y of [box.y0 - far.pad, box.y1 + far.pad]) {
      const [cx, cy] = moved(m, x, y);
      out.x0 = Math.min(out.x0, cx);
      out.y0 = Math.min(out.y0, cy);
      out.x1 = Math.max(out.x1, cx);
      out.y1 = Math.max(out.y1, cy);
    }
  }
  return out;
}

/** The distance to a picture's coast in steps of the water's scale, below 0 on its land. */
export function stepsAt(shore: Shore, x: number, y: number): number | null {
  const far = farAt(shore, x, y);
  return far === null ? null : far * shore.stretch;
}
