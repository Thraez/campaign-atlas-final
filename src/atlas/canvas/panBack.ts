/**
 * No one gets lost at sea (R-123, R-125): how far to pan back, and how close one can zoom over open
 * sea before the last map is off the screen. Pure: no React, no Leaflet; `KeepInReach` moves the
 * map, `ViewZoomCeiling` sets the limit.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Point } from "../content/schema";
import { pathReachesPolygon, pointInPolygon } from "../geometry/polygon";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { TreeView, Viewport } from "../ocean/zoomHandoff";
import { apply, invert, multiply, scaleOf, type Matrix } from "./matrix";
import { isBlended, oceanReach } from "./canvasGeometry";
import {
  copiesSeen,
  placeInView,
  sceneFor,
  shownRoots,
  viewToScreen,
  type SceneCamera,
} from "./scene";

/** How far onto the screen a map has to reach, in px. */
export const KEEP_PX = 80;

/** So much of a corner of the screen is no place for a map to show: the minimap, the buttons. */
const CORNER_PX = 240;

/** Closer than this is there: a pan goes by whole pixels. */
const THERE_PX = 1;

/** The point of the line a-b nearest to `p`. */
function nearestOn(a: Point, b: Point, p: Point): Point {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long;
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + k * dx, a[1] + k * dy];
}

/** The shortest way from one shape to another that lies apart from it; both without dents. */
export function gap(from: readonly Point[], to: readonly Point[]): Point {
  let best: Point = [Infinity, Infinity];
  const offer = (a: Point, b: Point) => {
    const way: Point = [b[0] - a[0], b[1] - a[1]];
    if (Math.hypot(...way) < Math.hypot(...best)) best = way;
  };
  const next = (shape: readonly Point[], i: number) => shape[(i + 1) % shape.length];
  for (const p of from) to.forEach((q, i) => offer(p, nearestOn(q, next(to, i), p)));
  for (const q of to) from.forEach((p, i) => offer(nearestOn(p, next(from, i), q), q));
  return best;
}

/**
 * How far the camera has to pan, in screen px, before the nearest of `maps` reaches `keep` px onto
 * the screen from every edge (a smaller one is then whole on it), and out of the corners, where
 * something may lie over it. Null when one does already, or there is none. `maps`: their corners on
 * screen, turned or not.
 */
export function panBack(
  maps: readonly (readonly Point[])[],
  { width, height }: Viewport,
  keep = KEEP_PX,
): [number, number] | null {
  const [mx, my] = [Math.min(keep, width / 2), Math.min(keep, height / 2)];
  const cut = Math.min(CORNER_PX, width / 2 - mx, height / 2 - my);
  const [x1, y1] = [width - mx, height - my];
  const middle: Point[] = [
    [mx + cut, my],
    [x1 - cut, my],
    [x1, my + cut],
    [x1, y1 - cut],
    [x1 - cut, y1],
    [mx + cut, y1],
    [mx, y1 - cut],
    [mx, my + cut],
  ];
  let best: Point | null = null;
  for (const map of maps) {
    if (!map.flat().every(Number.isFinite)) continue;
    const over =
      pathReachesPolygon([...map, map[0]], middle) || pointInPolygon(...middle[0], map as Point[]);
    const way = over ? ([0, 0] as Point) : gap(middle, map);
    if (Math.hypot(...way) < THERE_PX) return null;
    if (!best || Math.hypot(...way) < Math.hypot(...best)) best = way;
  }
  return best;
}

/**
 * The corners on screen of the maps one can be at: all on the ocean, and those in them whose
 * picture shows, since a town can reach past the edge of its land.
 */
export function mapsToReach(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
): Point[][] {
  const inside = sceneFor(tree, view, camera, viewport).maps.filter(
    (m) => m.node.parentId !== null && m.picture >= 0.5,
  );
  return [
    ...lands(tree, view, camera, viewport),
    ...inside.map((m) => corners(tree, m.node, m.screen, viewport)),
  ];
}

/**
 * So much of a picture blended into the sea is taken for sea, on each side. The atlas doesn't say
 * where in it the land begins; on Isak's maps that is at 0 to 20% (R-125).
 */
const SEA_EDGE = 0.15;

/**
 * The top-level maps' corners on screen. `bare`: without the sea at the edges of blended ones, for
 * what a player at sea still sees.
 */
function lands(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  bare = false,
): Point[][] {
  const toScreen = viewToScreen(camera, viewport);
  return shownRoots(tree, view).flatMap((node) => {
    const place = placeInView(tree, view, node.map.id);
    if (!place) return [];
    const at = corners(tree, node, multiply(toScreen, place), viewport);
    if (!bare || !isBlended(node.map)) return [at];
    const across = (i: number): Point => at[(i + 2) % 4];
    return [
      at.map((p, i): Point => [0, 1].map((k) => p[k] + (across(i)[k] - p[k]) * SEA_EDGE) as Point),
    ];
  });
}

/**
 * How far to pan, in screen px, before the middle of the screen is on the ocean again; null when it
 * is, or on a map. The sea within the ocean's own edges is a place to be: the next land may lie
 * more than a screen away.
 */
export function seaBack(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
): [number, number] | null {
  const reach = oceanReach(tree);
  const root = shownRoots(tree, view)[0];
  // The ocean's px in the view's: by any map on it, as the view may be of one deep inside.
  const inView = root && placeInView(tree, view, root.map.id);
  const onOcean = root && placeInView(tree, { kind: "ocean" }, root.map.id);
  if (!reach || !inView || !onOcean) return null;
  const middle: Point = [viewport.width / 2, viewport.height / 2];
  if (lands(tree, view, camera, viewport).some((l) => pointInPolygon(...middle, l))) return null;
  const toScreen = multiply(viewToScreen(camera, viewport), multiply(inView, invert(onOcean)));
  const [x, y] = apply(invert(toScreen), middle);
  const edge = apply(toScreen, [
    Math.min(reach.maxX, Math.max(reach.minX, x)),
    Math.min(reach.maxY, Math.max(reach.minY, y)),
  ]);
  const way: Point = [edge[0] - middle[0], edge[1] - middle[1]];
  return Math.hypot(...way) >= THERE_PX ? way : null;
}

/**
 * How close a zoom in about `at` (on screen) may come, at most `most`: over open sea it stops while
 * `KEEP_PX` of a map still shows, or is that near to the spot. No limit on a map, or without an
 * ocean.
 */
export function seaCeiling(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  at: Point,
  most: number,
): number {
  if (!tree.ocean) return most;
  const now = lands(tree, view, camera, viewport);
  if (now.length === 0 || now.some((l) => pointInPolygon(...at, l))) return most;
  const near = Math.min(...now.map((l) => Math.hypot(...gap([at], l))));
  const land = lands(tree, view, camera, viewport, true);
  /** Whether one still sees where the land is, once zoomed to `zoom` about the spot. */
  const seen = (zoom: number) => {
    const k = 2 ** (zoom - camera.zoom);
    if (near * k <= KEEP_PX) return true;
    const then = land.map((l) =>
      l.map(([x, y]): Point => [at[0] + (x - at[0]) * k, at[1] + (y - at[1]) * k]),
    );
    return panBack(then, viewport) === null;
  };
  if (camera.zoom >= most || seen(most)) return most;
  let [lo, hi] = [camera.zoom, most];
  if (!seen(lo)) return lo;
  while (hi - lo > 0.01) {
    const mid = (lo + hi) / 2;
    if (seen(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** A map's corners on screen, with the copies beside it that show. */
export function corners(tree: MapTree, node: MapTreeNode, screen: Matrix, vp: Viewport): Point[] {
  const { width: w, height: h } = node.map;
  const copies = copiesSeen(tree, node, Math.log2(scaleOf(screen)), vp) > 0 ? w : 0;
  const [x0, x1] = [-copies, w + copies];
  return ([[x0, 0], [x1, 0], [x1, h], [x0, h]] as Point[]).map((p) => apply(screen, p)); // prettier-ignore
}
