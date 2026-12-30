/**
 * The way back from an empty sea (R-123): how far to pan so that some map shows again. Pure: no
 * React, no Leaflet; `KeepInReach` moves the map.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Point } from "../content/schema";
import { pathReachesPolygon, pointInPolygon } from "../geometry/polygon";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { TreeView, Viewport } from "../ocean/zoomHandoff";
import { apply, multiply, scaleOf, type Matrix } from "./matrix";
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
  const toScreen = viewToScreen(camera, viewport);
  const roots = shownRoots(tree, view).flatMap((node) => {
    const place = placeInView(tree, view, node.map.id);
    return place ? [corners(tree, node, multiply(toScreen, place), viewport)] : [];
  });
  const inside = sceneFor(tree, view, camera, viewport).maps.filter(
    (m) => m.node.parentId !== null && m.picture >= 0.5,
  );
  return [...roots, ...inside.map((m) => corners(tree, m.node, m.screen, viewport))];
}

/** A map's corners on screen, with the copies beside it that show. */
export function corners(tree: MapTree, node: MapTreeNode, screen: Matrix, vp: Viewport): Point[] {
  const { width: w, height: h } = node.map;
  const copies = copiesSeen(tree, node, Math.log2(scaleOf(screen)), vp) > 0 ? w : 0;
  const [x0, x1] = [-copies, w + copies];
  return ([[x0, 0], [x1, 0], [x1, h], [x0, h]] as Point[]).map((p) => apply(screen, p)); // prettier-ignore
}
