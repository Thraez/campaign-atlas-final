/**
 * Which maps, and which things on a map, are drawn over the fog of a map above (R-124), for
 * `check-fog-safety`. The canvas draws a map on every map above it (ADR-0010), so a frame past its
 * parent's edge, or a picture or pin past its map's, can end up on fog further up.
 *
 * Worked out apart from the resolver, which cuts the shape at every fog edge and asks each piece:
 * here the corners of what is drawn are carried up by the canvas's own transform, and the part of
 * the shape that no reveal lights is cut out with `clipper-lib`.
 */
import ClipperLib from "clipper-lib";
import type { ClipType, Path, Paths } from "clipper-lib";
import type { FogOverlay, Point } from "../../src/atlas/content/schema";
import type { MapModel } from "../../src/atlas/content/atlasModel";
import { isLit } from "../../src/atlas/fog/effectiveLit";
import { childToParent, type MapSize } from "../../src/atlas/geometry/mapPlace";

const { Clipper, PolyType, PolyFillType } = ClipperLib;
const { ctIntersection, ctUnion, ctDifference } = ClipperLib.ClipType;

/** Past this clipper-lib can't count: it calls the browser's `alert`, and then throws. */
const TOO_FAR = 2 ** 52 - 1;

/** The shape's longest side in clipper's whole numbers. */
const FINE = 2 ** 17;

const box = (x: number, y: number, width: number, height: number): Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];

function combine(type: ClipType, subject: Paths, clip: Paths): Paths {
  const c = new Clipper();
  c.AddPaths(subject, PolyType.ptSubject, true);
  c.AddPaths(clip, PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(type, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
}

/** Rounding leaves a seam of about a unit along an edge: what is thinner than this is one. */
const SEAM = 4;

/** The shapes without their outermost half seam, so a seam is gone. */
function drawnIn(paths: Paths): Paths {
  const c = new ClipperLib.ClipperOffset();
  c.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const left: Paths = [];
  c.Execute(left, -SEAM / 2);
  return left;
}

/** Map pixels to clipper's whole numbers, so fine that the longest side of `points` is `FINE`. */
function gridFor(points: readonly Point[]): ((points: readonly Point[]) => Path) | null {
  const sides = points.map((p, i) => {
    const q = points[(i + 1) % points.length];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  const longest = Math.max(...sides);
  if (!(longest > 0) || !Number.isFinite(longest + points.flat().reduce((a, b) => a + b))) {
    return null;
  }
  const k = FINE / longest;
  return (some) =>
    some.map(([x, y]) => {
      const at = { X: Math.round(x * k), Y: Math.round(y * k) };
      if (!(Math.abs(at.X) <= TOO_FAR && Math.abs(at.Y) <= TOO_FAR)) {
        throw new Error(`(${x}, ${y}) is too far out for a shape ${longest} pixels long`);
      }
      return at;
    });
}

/** The part of `ground` that no reveal lights, or that a fog shape covers. */
function unlit(ground: Paths, fog: FogOverlay, path: (points: readonly Point[]) => Path): Paths {
  /** Each shape on its own is read as `isLit` reads it: even-odd. */
  const joined = (shapes: readonly Point[][]) =>
    combine(
      ctUnion,
      shapes.flatMap((s) => Clipper.SimplifyPolygon(path(s), PolyFillType.pftEvenOdd)),
      [],
    );
  const lit = combine(
    ctDifference,
    combine(ctIntersection, ground, joined(fog.reveals)),
    joined(fog.conceals ?? []),
  );
  return combine(ctDifference, ground, lit);
}

/** True when part of `shape`, in the fogged map's pixels, is on that map and nothing lights it. */
export function overFog(shape: readonly Point[], fog: FogOverlay, size: MapSize): boolean {
  // No ground to cut out: the one spot all its corners are on has the answer.
  if (shape.length > 0 && shape.every(([x, y]) => x === shape[0][0] && y === shape[0][1])) {
    return pointOverFog(shape[0], fog, size);
  }
  const path = gridFor(shape);
  if (!path) return true;
  const ground = combine(
    ctIntersection,
    Clipper.SimplifyPolygon(path(shape), PolyFillType.pftEvenOdd),
    [path(box(0, 0, size.width, size.height))],
  );
  return drawnIn(unlit(ground, fog, path)).length > 0;
}

/** Fog is read a hair inside the right and bottom border: a reveal can't light its own edge there. */
const INSIDE = 1e-6;

/** True when a spot is on the fogged map and nothing lights it. */
export function pointOverFog([x, y]: Point, fog: FogOverlay, { width, height }: MapSize): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  if (x < 0 || y < 0 || x > width || y > height) return false;
  return !isLit(Math.min(x, width - INSIDE), Math.min(y, height - INSIDE), fog);
}

/** True when a stop of the route, or any stretch between two, is on the fogged map and nothing lights it. */
export function pathOverFog(points: readonly Point[], fog: FogOverlay, size: MapSize): boolean {
  if (points.length === 0 || points.some((p) => pointOverFog(p, fog, size))) return true;
  const path = gridFor(points);
  if (!path) return false; // all its stops are one spot
  const dark = drawnIn(unlit([path(box(0, 0, size.width, size.height))], fog, path));
  if (dark.length === 0) return false;
  const c = new Clipper();
  c.AddPath(path(points), PolyType.ptSubject, false);
  c.AddPaths(dark, PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ctIntersection, tree, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return Clipper.OpenPathsFromPolyTree(tree).length > 0;
}

/**
 * The ids of the maps drawn, in any part, over the fog of any map above them. Throws, naming the
 * map, when that can't be worked out: the scan then fails.
 */
export function mapsOverFog(
  maps: readonly MapModel[],
  fogs: ReadonlyMap<string, FogOverlay>,
): Set<string> {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const over = new Set<string>();
  for (const map of maps) {
    const pictures = map.layers.map((l) => box(l.x, l.y, l.width, l.height));
    // Beside a map that wraps the canvas repeats its pictures, not the map.
    let drawn = [
      box(0, 0, map.width, map.height),
      ...(map.wrapX ? beside(pictures, map.width) : pictures),
    ];
    const seen = new Set([map.id]);
    for (let at = map; at.parent !== undefined && at.frame;) {
      const upper = byId.get(at.parent);
      if (!upper || seen.has(upper.id)) break; // a broken tree ships nothing: the resolver's to say
      seen.add(upper.id);
      const { frame } = at;
      const size = at;
      drawn = drawn.map((shape) => shape.map((p) => childToParent(frame, size, p)));
      const fog = fogs.get(upper.id);
      const here = upper.wrapX ? beside(drawn, upper.width) : drawn;
      try {
        if (fog?.enabled && here.some((shape) => overFog(shape, fog, upper))) over.add(map.id);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(`can't tell if map "${map.id}" lies over the fog of "${upper.id}": ${why}`);
      }
      at = upper;
    }
  }
  return over;
}

/** The shapes and their places on the copies left and right of a map that wraps. */
const beside = (shapes: readonly Point[][], width: number): Point[][] =>
  [0, -width, width].flatMap((by) =>
    shapes.map((shape) => shape.map(([x, y]): Point => [x + by, y])),
  );

/** Asks of what sits on a map whether it lies over the fog of one map above, by its own map's pixels. */
export interface FogAbove {
  upper: string;
  pin: (at: Point) => boolean;
  path: (points: readonly Point[]) => boolean;
  area: (points: readonly Point[]) => boolean;
}

/** The fogged maps above the map `id`, the nearest first. */
export function fogAbove(
  maps: readonly MapModel[],
  fogs: ReadonlyMap<string, FogOverlay>,
  id: string,
): FogAbove[] {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const own = byId.get(id);
  const out: FogAbove[] = [];
  /** The points where they are drawn on the map reached so far: on a map that wraps, three times. */
  let carry = (points: readonly Point[]): Point[][] =>
    own?.wrapX ? beside([points as Point[]], own.width) : [points as Point[]];
  const seen = new Set([id]);
  for (let at = own; at?.parent !== undefined && at.frame;) {
    const upper = byId.get(at.parent);
    if (!upper || seen.has(upper.id)) break;
    seen.add(upper.id);
    const { frame } = at;
    const size = at;
    const below = carry;
    carry = (points) =>
      below(points).map((shape) => shape.map((p) => childToParent(frame, size, p)));
    const fog = fogs.get(upper.id);
    if (fog?.enabled) {
      const here = carry;
      const any =
        (over: (shape: Point[], fog: FogOverlay, size: MapSize) => boolean) =>
        (points: readonly Point[]) =>
          (upper.wrapX ? beside(here(points), upper.width) : here(points)).some((shape) =>
            over(shape, fog, upper),
          );
      out.push({
        upper: upper.id,
        pin: (p) => any(([q]) => pointOverFog(q, fog, upper))([p]),
        path: any(pathOverFog),
        area: any(overFog),
      });
    }
    at = upper;
  }
  return out;
}
