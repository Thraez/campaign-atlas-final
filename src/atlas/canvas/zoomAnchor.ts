/**
 * The zoom handoff's pure helpers (`ZoomHandoff`): the zoom's anchor and the
 * handoff it asks for, the limits a view will have once shown, and how soon
 * after input a pan's moveend still belongs to that input. Kept out of the
 * component file.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Map as LeafletMap } from "leaflet";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import {
  enterZoom,
  mapFitZoom,
  nextView,
  offsetOf,
  type HandoffOptions,
  type TreeView,
  type ViewCamera,
  type Viewport,
} from "../ocean/zoomHandoff";
import type { Point } from "../content/schema";
import { oceanFitBox } from "./canvasGeometry";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, oceanMinZoom } from "./OceanZoomLimit";

/**
 * How soon after user input a pan's moveend still belongs to that input (the
 * fling a wheel, pinch or double-click stops). Leaflet's wheel zoom waits up to
 * 40 ms (`wheelDebounceTime`) before it stops the pan; a pinch and a
 * double-click stop it at once. A keyboard pan animates for 250 ms, so its own
 * moveend still clears the flag.
 */
export const INPUT_STOP_WINDOW_MS = 150;

/**
 * How far out the canvas goes, in the ocean's zoom: the fit of the ocean (`OceanZoomLimit`).
 */
export function oceanFloor(tree: MapTree, size: { x: number; y: number }): number | null {
  if (!tree.ocean) return null;
  const box = oceanFitBox(tree);
  const w = box ? box.maxX - box.minX : tree.ocean.width;
  const h = box ? box.maxY - box.minY : tree.ocean.height;
  return oceanMinZoom(size, w, h);
}

/** The same for a map: the ocean's floor in the map's own zoom, so the outermost view is one. */
export function mapFloor(tree: MapTree, node: MapTreeNode, size: { x: number; y: number }): number {
  const floor = oceanFloor(tree, size);
  if (floor === null) return CANVAS_MIN_ZOOM;
  let offset = 0;
  let n: MapTreeNode | undefined = node;
  while (n) {
    offset += offsetOf(n) ?? 0;
    n = n.parentId === null ? undefined : tree.byId.get(n.parentId);
  }
  return floor + offset;
}

const enterZooms = (tree: MapTree, inside: readonly MapTreeNode[], vp: Viewport): number[] =>
  inside.map((n) => enterZoom(tree, n, vp) ?? -Infinity);

/**
 * How close the user may zoom over the open ground of `view`: `CANVAS_MAX_ZOOM` on the ocean; a map
 * has its own `zoom.max`, never so low that it doesn't fit the screen, that one can't zoom into it,
 * or, up to `CANVAS_MAX_ZOOM`, that a map inside it can't be entered. Over a smaller map inside one
 * gets closer (`closestAt`).
 */
export function zoomCeiling(tree: MapTree, view: TreeView, size: { x: number; y: number }): number {
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  if (!node) return CANVAS_MAX_ZOOM;
  const vp = { width: size.x, height: size.y };
  const needed = Math.max(mapFitZoom(tree, node, vp), ...enterZooms(tree, node.children, vp));
  // Where a zoom in lands: it may not be thrown back from there.
  const landing = tree.ocean ? enterZooms(tree, [node], vp)[0] + (offsetOf(node) ?? 0) : -Infinity;
  return Math.max(
    node.map.zoom?.max ?? CANVAS_MAX_ZOOM,
    Math.min(CANVAS_MAX_ZOOM, needed),
    landing,
  );
}

/**
 * The zooms at which `view` can be shown: from the canvas's floor to its ceiling, or as close as
 * the maps inside it are entered. A zoom out of a small one lands there, and must not be thrown back.
 */
export function viewZoomLimits(
  tree: MapTree,
  view: TreeView,
  size: { x: number; y: number },
): [number, number] {
  const vp = { width: size.x, height: size.y };
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  const ocean = view.kind === "ocean" && !!tree.ocean;
  const inside = node ? node.children : ocean ? tree.roots : [];
  const floor = node ? mapFloor(tree, node, size) : ocean ? oceanFloor(tree, size) : null;
  return [
    floor ?? CANVAS_MIN_ZOOM,
    Math.max(zoomCeiling(tree, view, size), ...enterZooms(tree, inside, vp)),
  ];
}

/**
 * How close one may zoom in `view` at a point, in its own zoom: the limit of the
 * deepest map a zoom in there leads to (R-123), so one pinch or wheel goes on
 * through every map on the way.
 */
export function closestAt(
  tree: MapTree,
  view: TreeView,
  point: Point,
  size: { x: number; y: number },
): number {
  const own = zoomCeiling(tree, view, size);
  const far = 60;
  const vp = { width: size.x, height: size.y };
  const r = nextView(tree, view, { center: point, zoom: far }, vp, { direction: "in" });
  if (r.kind === "stay") return own;
  const there = zoomCeiling(tree, r.view, size) - (r.camera.zoom - far);
  return Math.max(own, there);
}

/** Sets Leaflet's option directly: its own `setMaxZoom` would animate a zoom that is too close now. */
export function setCeiling(map: LeafletMap, max: number) {
  if (map.options.maxZoom === max) return;
  map.options.maxZoom = max;
  map.fire("zoomlevelschange");
}

/** Before the page's own camera, which is no zoom at sea: as close as the view can be shown. */
export function openCeiling(map: LeafletMap, tree: MapTree, view: TreeView) {
  const size = map.getSize();
  if (!(size.x > 0 && size.y > 0)) return;
  setCeiling(map, Math.max(map.getMaxZoom(), viewZoomLimits(tree, view, size)[1]));
}

/** Turns an offset clockwise on screen by `turn` degrees. */
function turned([x, y]: Point, turn: number): Point {
  if (!turn) return [x, y];
  const rad = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  return [x * cos - y * sin, x * sin + y * cos];
}

/**
 * The zoom's anchor: the view point that sat at the same screen point before
 * and after a zoom from (`c0`, `z0`) to (`c1`, `z1`) (Leaflet's wheel and
 * double-click zoom about the pointer, a pinch about its centre), and its
 * screen offset from the centre. A zoom about the centre gives the centre.
 * Null when there is no such point on the screen (no zoom change, or a pan
 * moved the map during the zoom): the caller then uses the centre.
 * Screen px = view px * 2^zoom, turned by `turn`; both are measured from the centre.
 */
export function zoomAnchor(
  c0: Point,
  z0: number,
  c1: Point,
  z1: number,
  size: { x: number; y: number },
  turn = 0,
): { point: Point; offset: Point } | null {
  const d = 2 ** -z0 - 2 ** -z1;
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null;
  const inView: Point = [(c1[0] - c0[0]) / d, (c1[1] - c0[1]) / d];
  const offset = turned(inView, turn);
  // A pixel of slack for rounding at the edge.
  if (Math.abs(offset[0]) > size.x / 2 + 1 || Math.abs(offset[1]) > size.y / 2 + 1) return null;
  const k0 = 2 ** -z0;
  return { point: [c0[0] + inView[0] * k0, c0[1] + inView[1] * k0], offset };
}

/**
 * The handoff a zoom's anchor asks for (P-04), or null when the anchor stays.
 * The new camera keeps the anchor's ground at the same screen offset from the
 * centre, at the zoom the new view will really show: setView clamps the zoom
 * to its limits (the ocean's floor) but keeps the centre.
 */
export function anchoredHandoff(
  tree: MapTree,
  view: TreeView,
  anchor: { point: Point; offset: Point },
  zoom: number,
  size: { x: number; y: number },
  opts: HandoffOptions,
  turnOf: (view: TreeView) => number = () => 0,
): { view: TreeView; camera: ViewCamera } | null {
  const viewport = { width: size.x, height: size.y };
  const r = nextView(tree, view, { center: anchor.point, zoom }, viewport, opts);
  if (r.kind !== "handoff") return null;
  const [lo, hi] = viewZoomLimits(tree, r.view, size);
  const z = Math.min(hi, Math.max(lo, r.camera.zoom));
  const k = 2 ** -z;
  const c = r.camera.center;
  const [dx, dy] = turned(anchor.offset, -turnOf(r.view));
  return { view: r.view, camera: { center: [c[0] - dx * k, c[1] - dy * k], zoom: z } };
}
