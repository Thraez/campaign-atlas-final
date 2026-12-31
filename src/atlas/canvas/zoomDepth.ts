/**
 * How close one can zoom in at a spot (R-125): one rule for the whole canvas. Every map has a depth
 * of its own, and the open sea has one too; the deepest layer at the spot decides. So a zoom in goes
 * on through every map on the way, and stops where there is nothing more to see. Pure: the wheel, a
 * pinch, the buttons, the keys and the canvas's own flights all ask `depthAt`.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { V1_ZOOM } from "../content/v1Zoom";
import type { MapDocument, Point } from "../content/schema";
import { childToParent, mapToOcean, type MapTree, type MapTreeNode } from "../ocean/mapTree";
import {
  HUGE_PX,
  enterZoom,
  mapFitZoom,
  nextView,
  offsetOf,
  type TreeView,
} from "../ocean/zoomHandoff";
import { pointInPolygon } from "../geometry/polygon";
import { gap } from "./panBack";
import { CANVAS_MAX_ZOOM } from "./OceanZoomLimit";

type Size = { x: number; y: number };

/** A picture is pleasant to look at up to so many screen px for each of its own. */
export const PICTURE_PX = 4;

/** This near to a map's edge, in screen px, one still aims at that map: a small town is hard to hit. */
export const NEAR_PX = 40;

/** So that rounding never ends a zoom in just short of the map it goes to. */
const SLACK = 1e-9;

/** Closer than any map goes. */
const FAR = 60;

/** The zoom up to which a map's sharpest picture looks well; undefined without a picture. */
function pictureDepth(map: MapDocument): number | undefined {
  const sharpest = Math.max(
    ...(map.layers ?? []).map((l) => (l.src && l.width > 0 ? (l.pxWidth ?? l.width) / l.width : 0)),
  );
  return sharpest > 0 ? Math.log2(PICTURE_PX * sharpest) : undefined;
}

/** The closest zoom set for a map. The range every map had in the old format was no one's choice. */
function chosenDepth({ zoom }: MapDocument): number | undefined {
  return zoom?.min === V1_ZOOM.min && zoom.max === V1_ZOOM.max ? undefined : zoom?.max;
}

/**
 * A map's own depth, in its own zoom: its `zoom.max`, else as far as its picture looks well. Never so
 * low that the map doesn't fit the screen, or that a zoom in can't land on it.
 */
export function mapDepth(tree: MapTree, node: MapTreeNode, size: Size): number {
  const vp = { width: size.x, height: size.y };
  const enter = enterZoom(tree, node, vp);
  return Math.max(
    chosenDepth(node.map) ?? pictureDepth(node.map) ?? CANVAS_MAX_ZOOM,
    mapFitZoom(tree, node, vp),
    enter === null || (node.parentId === null && !tree.ocean)
      ? -Infinity
      : enter + offsetOf(node)! + SLACK,
  );
}

/**
 * The open sea's depth, the same all over: the middle one of the depths of the lands on it, so that a
 * coast and the water beside it end at about the same size.
 */
export function seaDepth(tree: MapTree, size: Size): number {
  const lands = tree.roots
    .filter((n) => offsetOf(n) !== null)
    .map((n) => mapDepth(tree, n, size) - offsetOf(n)!)
    .sort((a, b) => a - b);
  if (!tree.ocean || lands.length === 0) return CANVAS_MAX_ZOOM;
  const mid = (lands.length - 1) / 2;
  return (lands[Math.floor(mid)] + lands[Math.ceil(mid)]) / 2;
}

/** A map's zoom less the ocean's, or less that of the outermost map without one. */
export function worldZoom(tree: MapTree, node: MapTreeNode): number {
  const parent = node.parentId === null ? undefined : tree.byId.get(node.parentId);
  return (offsetOf(node) ?? 0) + (parent ? worldZoom(tree, parent) : 0);
}

/** The depth of a view's open ground, in its own zoom, whatever lies in it. */
export function groundDepth(tree: MapTree, view: TreeView, size: Size): number {
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  return node ? mapDepth(tree, node, size) : seaDepth(tree, size);
}

const insideOf = (tree: MapTree, view: TreeView): readonly MapTreeNode[] =>
  view.kind === "ocean"
    ? tree.ocean
      ? tree.roots
      : []
    : (tree.byId.get(view.mapId)?.children ?? []);

/** How far a point lies from a map in `view`, in that view's px. */
function apart(node: MapTreeNode, p: Point): number {
  const { width: w, height: h, frame } = node.map;
  const out = (q: Point) =>
    node.parentId === null
      ? mapToOcean(node.placement!, node.map, q)
      : childToParent(frame!, node.map, q);
  const box = ([[0, 0], [w, 0], [w, h], [0, h]] as Point[]).map(out); // prettier-ignore
  return pointInPolygon(...p, box) ? 0 : Math.hypot(...gap([p], box));
}

/**
 * How close one can zoom in on a spot, in the zoom of `view`. The spot is in the view's own px: under
 * the pointer, between the fingers, or the middle of the screen.
 * Beside a map one gets on towards it until its edge is `NEAR_PX` away, so the stop is always the
 * same one, however large the steps are. It ends before the picture of the map round it begins to go
 * for its size: there is no land beside the town then.
 */
export function depthAt(tree: MapTree, view: TreeView, spot: Point, size: Size): number {
  const vp = { width: size.x, height: size.y };
  const r = nextView(tree, view, { center: spot, zoom: FAR }, vp, { direction: "in" });
  const there = r.kind === "stay" ? { view, camera: { center: spot, zoom: FAR } } : r;
  /** The zoom of the layer there, less that of the view. */
  const off = there.camera.zoom - FAR;
  let depth = groundDepth(tree, there.view, size) - off;
  const round = there.view.kind === "map" ? tree.byId.get(there.view.mapId)?.map : undefined;
  const fades = round ? Math.log2(HUGE_PX / 2 / Math.max(round.width, round.height)) : Infinity;
  for (const node of insideOf(tree, there.view)) {
    const more = offsetOf(node);
    if (more === null) continue;
    const far = apart(node, there.camera.center);
    const near = Math.min(Math.log2(NEAR_PX / far), fades) - off;
    depth = Math.max(depth, Math.min(mapDepth(tree, node, size) - more - off, near));
  }
  return depth;
}

/**
 * As close as any layer round `view` goes, in the view's zoom: what the canvas can be shown at. One
 * who drags from a deep spot to a shallow one keeps the zoom, and only gets no closer (`depthAt`).
 */
export function deepestZoom(tree: MapTree, view: TreeView, size: Size): number {
  const own = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  let top = own;
  while (top?.parentId) top = tree.byId.get(top.parentId);
  const from = tree.ocean ? tree.roots : top ? [top] : [];
  const down = (nodes: readonly MapTreeNode[]): number[] =>
    nodes.flatMap((n) => [mapDepth(tree, n, size) - worldZoom(tree, n), ...down(n.children)]);
  return Math.max(
    groundDepth(tree, view, size),
    ...down(from).map((z) => z + (own ? worldZoom(tree, own) : 0)),
  );
}
