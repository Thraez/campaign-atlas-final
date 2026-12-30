/**
 * The ground a map, and each thing on it, covers on each map above it, in that map's own pixels
 * (R-124). The canvas draws a map on all of them (ADR-0010), so the resolver (rules 3, 4 and 9),
 * and the editor's list of what an area hides, test it on all of them. Geometry only: what hides is the resolver's to say.
 */
import { polygonContainsStrictly, polygonsTouch } from "../geometry/polygon";
import { childToParent, frameQuads, type MapSize } from "../geometry/mapPlace";
import type { MapFrame, Point } from "./schema";

/** What this needs of a map. */
export interface GroundMap extends MapSize {
  parent?: string;
  frame?: MapFrame;
  wrapX?: boolean;
  layers: readonly { x: number; y: number; width: number; height: number }[];
}

type Quad = Point[];

export interface Ground {
  /**
   * The map's frame on the upper map (both ways of turning it, and its place on the copies beside
   * an upper map that wraps), each with the frames of the maps between the two at the same place.
   * Its frame on its direct parent is not in here: `frameQuads` has that.
   */
  frames: { quad: Quad; around: Quad[] }[];
  /**
   * What its pictures draw past its own edge. The part on the map is not in here: that ground is
   * the map's, and follows its frame.
   */
  pictures: { quad: Quad; part: "picture" | "copy" }[];
}

/** What of a map lies on the ground: its frame, a picture past its edge, or one on the copy beside a map that wraps. */
export type GroundPart = "frame" | "picture" | "copy";

/**
 * Carrying a corner through several maps rounds it a little. A shape so carried is drawn in by this
 * many pixels (and never by more than a thousandth), so one that only shares an edge with hidden
 * ground isn't taken to lie on it.
 */
const HAIR = 1e-6;

/** The shape drawn in towards its middle by a hair at the ends of a stretch `across` long. */
function drawnIn(shape: Point[], across: number): Point[] {
  const cx = shape.reduce((sum, p) => sum + p[0], 0) / shape.length;
  const cy = shape.reduce((sum, p) => sum + p[1], 0) / shape.length;
  const k = 1 - Math.min(1e-3, across > 0 ? (2 * HAIR) / across : 0);
  return shape.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

/** A rectangle's shorter side: its long edges have to move by the hair too. */
const shortestSide = (quad: Quad) =>
  Math.min(
    ...quad.map((p, i) => {
      const q = quad[(i + 1) % quad.length];
      return Math.hypot(q[0] - p[0], q[1] - p[1]);
    }),
  );

/** How far an area reaches. Not its shortest side: two corners almost on one spot say nothing of its size. */
function reach(points: readonly Point[]): number {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** How far aside a map is drawn: once, and for one that wraps also on the copies beside it. */
const sidesOf = ({ width, wrapX }: Pick<GroundMap, "width" | "wrapX">) =>
  wrapX ? [0, -width, width] : [0];

/** A point of `chain[from]`, in the pixels of the last map of the chain. Every map but that one has a frame. */
function lifted(chain: readonly GroundMap[], from: number, point: Point): Point {
  let at = point;
  for (let i = from; i < chain.length - 1; i++) at = childToParent(chain[i].frame!, chain[i], at);
  return at;
}

const box = (x0: number, y0: number, x1: number, y1: number): Quad => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** The parts of a map's pictures that are drawn past its own edge, in its own pixels. */
function picturesPastEdge({ width, height, wrapX, layers }: GroundMap): Ground["pictures"] {
  return sidesOf({ width, wrapX }).flatMap((side) =>
    layers.flatMap(({ x, y, width: w, height: h }) => {
      const [x0, x1, y1] = [x + side, x + w + side, y + h];
      // Written so that a number that isn't one counts as past the edge.
      if (x0 >= -HAIR && y >= -HAIR && x1 <= width + HAIR && y1 <= height + HAIR) return [];
      const part = side === 0 ? ("picture" as const) : ("copy" as const);
      const whole = box(x0, y, x1, y1);
      // One without a size can't be cut up, and hides the map wherever it can't be tested.
      if (!(w > 0 && h > 0)) return [{ quad: whole, part }];
      const [left, right] = [Math.max(x0, 0), Math.min(x1, width)];
      return [
        box(x0, y, Math.min(x1, 0), y1),
        box(Math.max(x0, width), y, x1, y1),
        box(left, y, right, Math.min(y1, 0)),
        box(left, Math.max(y, height), right, y1),
      ]
        .filter(([a, , c]) => c[0] - a[0] > HAIR && c[1] - a[1] > HAIR)
        .map((quad) => ({ quad, part }));
    }),
  );
}

/**
 * The map's ground on the last map of `chain`: the map itself, its parent, and so on up. Null when
 * a map on the way can't be placed, so the caller can't know and must hide it.
 */
export function groundOn(chain: readonly GroundMap[]): Ground | null {
  const upper = chain[chain.length - 1];
  const lift = (quad: Quad, from: number) => quad.map((p) => lifted(chain, from, p));
  const own: Quad[][] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const quads = chain[i].frame ? frameQuads(chain[i].frame!) : null;
    if (!quads) return null;
    own.push(quads.map((q) => lift(q, i + 1)));
  }
  const [frame, ...between] = own;
  const past = picturesPastEdge(chain[0]).map((p) => ({ ...p, quad: lift(p.quad, 0) }));

  const ground: Ground = { frames: [], pictures: [] };
  for (const side of sidesOf(upper)) {
    const put = (quad: Quad) =>
      drawnIn(
        quad.map(([x, y]) => [x + side, y]),
        shortestSide(quad),
      );
    const around = between.flat().map(put);
    if (chain.length > 2 || side !== 0) {
      for (const quad of frame) ground.frames.push({ quad: put(quad), around });
    }
    ground.pictures.push(...past.map((p) => ({ ...p, quad: put(p.quad) })));
  }
  const all = [
    ...ground.frames.flatMap((f) => [f.quad, ...f.around]),
    ...ground.pictures.map((p) => p.quad),
  ];
  return all.flat(2).every(Number.isFinite) ? ground : null;
}

/** One place where what sits on a map is drawn on a map above it. */
export interface Place {
  /** The points of a pin or a route there. A point that isn't one stays as it is. */
  path: (points: readonly unknown[]) => unknown[];
  /** The outline of an area there, drawn in by a hair. */
  area: (points: readonly unknown[]) => unknown[];
  /** It is on the copy beside its own map, which wraps. */
  copy: boolean;
}

/**
 * Where the things on the first map of `chain` are drawn on the last one, for a map that ships (so
 * all of them can be placed). The things on a map that wraps are drawn on its copies too.
 */
export function placesOn(chain: readonly GroundMap[]): Place[] {
  return sidesOf(chain[0]).flatMap((own) =>
    sidesOf(chain[chain.length - 1]).map((side): Place => {
      const put = ([x, y]: Point): Point => {
        const [px, py] = lifted(chain, 0, [x + own, y]);
        return [px + side, py];
      };
      const path = (points: readonly unknown[]) => points.map((p) => (isPoint(p) ? put(p) : p));
      return {
        path,
        area: (points) => {
          if (!points.every(isPoint)) return [...points];
          const there = points.map(put);
          return drawnIn(there, reach(there));
        },
        copy: own !== 0,
      };
    }),
  );
}

const isPoint = (p: unknown): p is Point =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/**
 * What of the ground lies on an area hidden for its own sake (rule 9), or null. A map may be drawn
 * round a hidden area, as a kingdom is round a hidden lair; that holds for a map further in only
 * when it, and every map between, goes round the area too. What a picture draws past the map's edge
 * has no such exception.
 */
export function groundTouches(
  { frames, pictures }: Ground,
  area: readonly Point[],
): GroundPart | null {
  const round = (quad: Quad) => polygonContainsStrictly(quad, area);
  if (frames.some((f) => polygonsTouch(f.quad, area) && ![f.quad, ...f.around].every(round))) {
    return "frame";
  }
  return pictures.find(({ quad }) => polygonsTouch(quad, area))?.part ?? null;
}
