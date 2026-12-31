/**
 * Which map one is in after a pan (R-123). Pure: `KeepInReach` asks, once the canvas rests.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Point } from "../content/schema";
import { pointInPolygon } from "../geometry/polygon";
import type { MapTree } from "../ocean/mapTree";
import { nextView, type TreeView, type ViewCamera, type Viewport } from "../ocean/zoomHandoff";
import { apply, invert, multiply, scaleOf } from "./matrix";
import { corners, gap, panBack } from "./panBack";
import { placeInView, viewToScreen, type SceneCamera } from "./scene";
import { viewZoomLimits } from "./zoomAnchor";
import { depthAt } from "./zoomDepth";

/** Zooms this close are the same. */
const SAME_ZOOM = 1e-6;

/** So far past the current map's edge, in shares of the screen's shorter side, the middle is off it. */
const OFF_MAP = 0.1;

/** Whether the map in view still holds the middle of the screen, or nearly. The ocean always does. */
export function holdsMiddle(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
): boolean {
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  if (!node) return true;
  const past = OFF_MAP * Math.min(viewport.width, viewport.height);
  const own = corners(tree, node, viewToScreen(camera, viewport), viewport);
  const middle: Point = [viewport.width / 2, viewport.height / 2];
  return pointInPolygon(...middle, own) || Math.hypot(...gap([middle], own)) < past;
}

/**
 * The view one is in after a pan, with the same ground on screen; null while that is the same one.
 * It changes only when the current map no longer holds the middle of the screen, and then to what a
 * zoom in there would show (`nextView`). At open sea the current map stays for as long as it shows,
 * then the map it lies in does, then the ocean.
 *
 * It can't flip back and forth: the middle has to be well past the edge (`OFF_MAP`), and a map in
 * the current one takes over by a zoom only.
 */
export function viewAfterPan(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
): { view: TreeView; camera: ViewCamera } | null {
  const { center, zoom } = camera;
  const node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  const toScreen = viewToScreen(camera, viewport);
  if (node && holdsMiddle(tree, view, camera, viewport)) return null;
  const opts = { direction: "in" } as const;
  const there = nextView(tree, view, { center, zoom }, viewport, opts);
  if (there.kind === "stay") return null;
  let to: { view: TreeView; camera: ViewCamera } = there;
  if (there.view.kind === "ocean") {
    for (let n = node; n; n = n.parentId === null ? undefined : tree.byId.get(n.parentId)) {
      const place = placeInView(tree, view, n.map.id);
      if (!place || panBack([corners(tree, n, multiply(toScreen, place), viewport)], viewport))
        continue;
      if (n === node) return null;
      const at = { center: apply(invert(place), center), zoom: zoom + Math.log2(scaleOf(place)) };
      to = { view: { kind: "map", mapId: n.map.id }, camera: at };
      break;
    }
  }
  // Where that view can't show the ground at this size the picture would jump.
  const size = { x: viewport.width, y: viewport.height };
  const [least, most] = viewZoomLimits(tree, to.view, size);
  const z = to.camera.zoom;
  return z < least - SAME_ZOOM || z > most + SAME_ZOOM ? null : to;
}

/**
 * The view one is in once a zoom in about `spot` can go no closer; null while it can, or when it is
 * the same one. A zoom goes by the ground under the pointer, so beside a coast it ends in the ocean
 * with the land in the middle of the screen: then the middle decides, as after a pan. Not before the
 * end, or the next step in about that spot would lead back out.
 */
export function viewAtDepth(
  tree: MapTree,
  view: TreeView,
  spot: Point,
  camera: SceneCamera,
  size: { x: number; y: number },
): { view: TreeView; camera: ViewCamera } | null {
  if (camera.zoom < depthAt(tree, view, spot, size) - SAME_ZOOM) return null;
  const viewport = { width: size.x, height: size.y };
  const after = viewAfterPan(tree, view, camera, viewport);
  if (after || view.kind === "ocean") return after;
  // Beside a town in the map one is in: a pan leads into none, the end of a zoom in does.
  const there = nextView(tree, view, camera, viewport, { direction: "in" });
  if (there.kind === "stay" || there.view.kind === "ocean") return null;
  let node = tree.byId.get(there.view.mapId);
  while (node && node.map.id !== view.mapId)
    node = node.parentId === null ? undefined : tree.byId.get(node.parentId);
  return node && there.camera.zoom <= viewZoomLimits(tree, there.view, size)[1] + SAME_ZOOM
    ? there
    : null;
}
