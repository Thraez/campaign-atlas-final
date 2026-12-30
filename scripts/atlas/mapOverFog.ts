/**
 * Which maps are drawn over the fog of a map above them (R-124), for `check-fog-safety`. The canvas
 * draws a map on every map above it (ADR-0010), so a frame past its parent's edge, or a picture
 * past its map's, can end up on fog further up.
 *
 * Worked out apart from the resolver, which cuts the shape at every fog edge and asks each piece:
 * here the corners of what is drawn are carried up by the canvas's own transform, and the part of
 * the shape that no reveal lights is cut out with `clipper-lib`.
 */
import ClipperLib from "clipper-lib";
import type { ClipType, Path, Paths } from "clipper-lib";
import type { FogOverlay, Point } from "../../src/atlas/content/schema";
import type { MapModel } from "../../src/atlas/content/atlasModel";
import { childToParent } from "../../src/atlas/geometry/mapPlace";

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

function thickerThanSeam(paths: Paths): boolean {
  const c = new ClipperLib.ClipperOffset();
  c.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const left: Paths = [];
  c.Execute(left, -SEAM / 2);
  return left.length > 0;
}

/** True when part of `shape`, in the fogged map's pixels, is on that map and nothing lights it. */
export function overFog(
  shape: readonly Point[],
  fog: FogOverlay,
  size: { width: number; height: number },
): boolean {
  const sides = shape.map((p, i) => {
    const q = shape[(i + 1) % shape.length];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  const longest = Math.max(...sides);
  if (!(longest > 0) || !Number.isFinite(longest + shape.flat().reduce((a, b) => a + b))) {
    return true;
  }
  const k = FINE / longest;
  const path = (points: readonly Point[]): Path =>
    points.map(([x, y]) => {
      const at = { X: Math.round(x * k), Y: Math.round(y * k) };
      if (!(Math.abs(at.X) <= TOO_FAR && Math.abs(at.Y) <= TOO_FAR)) {
        throw new Error(`(${x}, ${y}) is too far out for a shape ${longest} pixels long`);
      }
      return at;
    });
  /** Each shape on its own is read as `isLit` reads it: even-odd. */
  const joined = (shapes: readonly Point[][]) =>
    combine(
      ctUnion,
      shapes.flatMap((s) => Clipper.SimplifyPolygon(path(s), PolyFillType.pftEvenOdd)),
      [],
    );
  const ground = combine(
    ctIntersection,
    Clipper.SimplifyPolygon(path(shape), PolyFillType.pftNonZero),
    [path(box(0, 0, size.width, size.height))],
  );
  const lit = combine(
    ctDifference,
    combine(ctIntersection, ground, joined(fog.reveals)),
    joined(fog.conceals ?? []),
  );
  return thickerThanSeam(combine(ctDifference, ground, lit));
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
