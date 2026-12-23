/**
 * Fog shapes for painting (E7). A campaign file stores a map's fog as reveals
 * and conceals, and a conceal always wins, so painting can't just add shapes:
 * "reveal" over an old conceal would do nothing. Here the lit part of the map
 * is worked out as one area, the stroke is added to or cut from it, and the
 * result is written back as reveals (its outlines) and conceals (its holes).
 *
 * Whole pixels throughout: `clipper-lib` works on integers, and fog is saved so.
 */
import ClipperLib from "clipper-lib";
import type { ClipType, IntPoint, Path, Paths, PolyNode, PolyTree } from "clipper-lib";
import type { Point } from "@/atlas/content/schema";
import { fogShapeProblem } from "@/atlas/fog/fogShape";

export interface FogShapes {
  reveals: Point[][];
  conceals: Point[][];
}
interface Size {
  width: number;
  height: number;
}

const { Clipper, PolyType, PolyFillType } = ClipperLib;
const { ctIntersection, ctUnion, ctDifference } = ClipperLib.ClipType;

/** Left-overs of cutting smaller than this many square pixels are dropped. */
const MIN_AREA = 9;

const toPath = (points: readonly Point[]): Path =>
  points.map(([x, y]) => ({ X: Math.round(x), Y: Math.round(y) }));
const toPoints = (path: Path): Point[] => path.map((p: IntPoint) => [p.X, p.Y]);
const rect = (x0: number, y0: number, x1: number, y1: number): Path =>
  toPath([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

function combine(type: ClipType, subject: Paths, clip: Paths): PolyTree {
  const c = new Clipper();
  c.AddPaths(subject, PolyType.ptSubject, true);
  c.AddPaths(clip, PolyType.ptClip, true);
  const out = new ClipperLib.PolyTree();
  c.Execute(type, out, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return out;
}
const pathsOf = (t: PolyTree): Paths => Clipper.PolyTreeToPaths(t);

/** Shapes as one area. Each on its own is read as `isLit` reads it: even-odd. */
const areaOf = (shapes: readonly (readonly Point[])[]): Paths =>
  pathsOf(
    combine(
      ctUnion,
      shapes
        .filter((s) => s.length >= 3)
        .flatMap((s) => Clipper.SimplifyPolygon(toPath(s), PolyFillType.pftEvenOdd)),
      [],
    ),
  );

const litTree = (fog: Partial<FogShapes>, size: Size): PolyTree =>
  combine(
    ctIntersection,
    pathsOf(combine(ctDifference, areaOf(fog.reveals ?? []), areaOf(fog.conceals ?? []))),
    [rect(0, 0, size.width, size.height)],
  );

/**
 * The outlines of the lit part, holes included: with the map's own edge they
 * make the fog's outline under the even-odd rule.
 */
export const litRings = (fog: Partial<FogShapes>, size: Size): Point[][] =>
  pathsOf(litTree(fog, size)).map(toPoints);

/** How much of the map is revealed, 0 to 1. */
export function litShare(fog: Partial<FogShapes>, size: Size): number {
  // Holes turn the other way round, so their areas subtract.
  const area = pathsOf(litTree(fog, size)).reduce((sum, p) => sum + Clipper.Area(p), 0);
  return Math.abs(area) / (size.width * size.height);
}

/** A share in words: a small spot is never "0%", which would say players see nothing. */
export const shareText = (share: number): string =>
  share > 0 && share < 0.01 ? "Less than 1%" : `${Math.round(share * 100)}%`;

const keep = (path: Path): boolean =>
  Math.abs(Clipper.Area(path)) >= MIN_AREA && fogShapeProblem(toPoints(path)) === null;

/**
 * Write a lit area as reveals and conceals. An outline becomes a reveal and a
 * hole a conceal, except a hole with something lit inside it: a conceal would
 * cover that too. There the area is cut in two through the hole, which leaves
 * it outside both halves. Reveals that meet at the cut lose nothing.
 */
function toShapes(tree: PolyTree): FogShapes {
  const out: FogShapes = { reveals: [], conceals: [] };
  const add = (outline: PolyNode) => {
    const holes = outline.Childs();
    for (const h of holes) h.Childs().forEach(add);
    const split = holes.find((h) => h.ChildCount() > 0);
    if (!split) {
      if (!keep(outline.Contour())) return;
      out.reveals.push(toPoints(outline.Contour()));
      for (const h of holes) if (keep(h.Contour())) out.conceals.push(toPoints(h.Contour()));
      return;
    }
    const xs = split.Contour().map((p) => p.X);
    const cut = Math.round((Math.min(...xs) + Math.max(...xs)) / 2);
    const own: Paths = [outline.Contour(), ...holes.map((h) => h.Contour())];
    const all = outline.Contour();
    const [x0, x1] = [Math.min(...all.map((p) => p.X)), Math.max(...all.map((p) => p.X))];
    const [y0, y1] = [Math.min(...all.map((p) => p.Y)), Math.max(...all.map((p) => p.Y))];
    for (const half of [rect(x0, y0, cut, y1), rect(cut, y0, x1, y1)]) {
      combine(ctIntersection, own, [half]).Childs().forEach(add);
    }
  };
  tree.Childs().forEach(add);
  return out;
}

/**
 * The fog after revealing (or covering again) a shape: one outline, or a brush
 * stroke's outline with the holes it goes round (`strokeShape`). Even-odd over
 * all of them together, so the middle of a loop isn't painted.
 */
export function paint(
  fog: Partial<FogShapes>,
  shape: readonly (readonly Point[])[],
  how: "reveal" | "cover",
  size: Size,
): FogShapes {
  const painted = pathsOf(
    combine(ctIntersection, Clipper.SimplifyPolygons(shape.map(toPath), PolyFillType.pftEvenOdd), [
      rect(0, 0, size.width, size.height),
    ]),
  );
  const type = how === "reveal" ? ctUnion : ctDifference;
  const { reveals, conceals } = toShapes(combine(type, pathsOf(litTree(fog, size)), painted));
  const over = (shapes: Point[][]) => shapes.map((s) => overEdge(s, size));
  return { reveals: over(reveals), conceals: over(conceals) };
}

/**
 * A shape along the map's right or bottom edge, taken one pixel past it. A
 * point on a shape's own right or bottom side isn't lit (`isLit`), so an area
 * drawn to the map's edge would otherwise stay under fog whatever is revealed.
 */
function overEdge(shape: readonly Point[], { width, height }: Size): Point[] {
  const right = (p: Point) => p[0] === width;
  const bottom = (p: Point) => p[1] === height;
  return shape.flatMap((p, i) => {
    if (!right(p) && !bottom(p)) return [p];
    const along = (q: Point) => (right(p) && right(q)) || (bottom(p) && bottom(q));
    const past: Point = [p[0] + (right(p) ? 1 : 0), p[1] + (bottom(p) ? 1 : 0)];
    // The point itself stays where the outline leaves the edge, so inside the map nothing moves.
    const before = along(shape.at(i - 1)!) ? [] : [p];
    const after = along(shape[(i + 1) % shape.length]) ? [] : [p];
    return [...before, past, ...after];
  });
}

/** What a round brush covers along a stroke; one point is one circle. */
export function strokeShape(points: readonly Point[], radius: number): Point[][] {
  const r = Math.max(1, radius);
  // Points closer than the brush can show add corners and nothing else.
  const path: Point[] = [];
  points.forEach((p, i) => {
    const last = path.at(-1);
    const far = !last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= r / 8;
    if (far || i === points.length - 1) path.push(p);
  });
  if (path.length === 0) return [];
  const offset = new ClipperLib.ClipperOffset(2, Math.max(0.5, r / 50));
  offset.AddPath(toPath(path), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  const out: Paths = [];
  offset.Execute(out, r);
  return Clipper.CleanPolygons(out, 1).map(toPoints);
}

/** A filled shape, larger by `by` all round. */
export function growShape(points: readonly Point[], by: number): Point[][] {
  const offset = new ClipperLib.ClipperOffset();
  offset.AddPaths(
    Clipper.SimplifyPolygon(toPath(points), PolyFillType.pftEvenOdd),
    ClipperLib.JoinType.jtMiter,
    ClipperLib.EndType.etClosedPolygon,
  );
  const out: Paths = [];
  offset.Execute(out, by);
  return Clipper.CleanPolygons(out, 1).map(toPoints);
}
