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
  nextView,
  type HandoffOptions,
  type TreeView,
  type ViewCamera,
} from "../ocean/zoomHandoff";
import type { Point } from "../content/schema";
import { oceanFitBox } from "./canvasGeometry";
import { CANVAS_MIN_ZOOM, oceanMinZoom } from "./OceanZoomLimit";
import { deepestZoom, depthAt, worldZoom } from "./zoomDepth";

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
  return floor + worldZoom(tree, node);
}

/**
 * The zooms at which `view` can be shown: from the canvas's floor to as close as any layer round it
 * goes. A pan to a shallow spot or a zoom out of a deep one lands there, and must not be thrown back;
 * how close one can zoom in is up to the spot (`depthAt`).
 */
export function viewZoomLimits(
  tree: MapTree,
  view: TreeView,
  size: { x: number; y: number },
): [number, number] {
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  const floor = node
    ? mapFloor(tree, node, size)
    : view.kind === "ocean"
      ? oceanFloor(tree, size)
      : null;
  return [floor ?? CANVAS_MIN_ZOOM, deepestZoom(tree, view, size)];
}

/** Sets Leaflet's option directly: its own `setMaxZoom` would animate a zoom that is too close now. */
export function setCeiling(map: LeafletMap, max: number) {
  if (map.options.maxZoom === max) return;
  map.options.maxZoom = max;
  map.fire("zoomlevelschange");
}

/**
 * Before the page's own camera: as close as one may zoom in on the spot it goes to (`depthAt`), or as
 * it is `now`. Without a spot as close as the view can be shown.
 */
export function openCeiling(
  map: LeafletMap,
  tree: MapTree,
  view: TreeView,
  to?: { spot: Point; now: number },
) {
  const size = map.getSize();
  if (!(size.x > 0 && size.y > 0)) return;
  const most = to
    ? Math.max(to.now, depthAt(tree, view, to.spot, size))
    : deepestZoom(tree, view, size);
  setCeiling(map, most);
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
