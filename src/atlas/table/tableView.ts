/**
 * The camera of the table window (R-123, part 5). Pure.
 *
 * PLAYER-SAFE: the player page imports this file. Import nothing editor-only.
 */
import { oceanFitBox } from "../canvas/canvasGeometry";
import { apply, invert, multiply, scaleOf } from "../canvas/matrix";
import { worldToView } from "../canvas/scene";
import type { Point } from "../content/schema";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView, ViewCamera, Viewport } from "../ocean/zoomHandoff";

/**
 * The closest zoom at which all of a rectangle shows. It is `span` wide and high in the view's
 * pixels, and lies `turn` degrees turned on the screen.
 */
export function zoomForSpan([w, h]: Point, turn: number, screen: Viewport): number {
  const rad = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))];
  return Math.log2(
    Math.min(screen.width / (w * cos + h * sin), screen.height / (w * sin + h * cos)),
  );
}

/**
 * On the ocean never further out than all the maps players have: the canvas stops there, and past it
 * lies only sea, where the DM may have more maps.
 */
export function withinOcean(tree: MapTree, camera: ViewCamera, screen: Viewport): ViewCamera {
  const box = oceanFitBox(tree);
  if (!box) return camera;
  const span: Point = [box.maxX - box.minX, box.maxY - box.minY];
  const zoom = zoomForSpan(span, 0, screen);
  if (camera.zoom > zoom) return camera;
  return { center: [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2], zoom };
}

/** The outermost space a view lies in: the ocean, or without one its outermost map. */
function worldOf(tree: MapTree, view: TreeView): string | null {
  if (tree.ocean) return "";
  if (view.kind === "ocean") return null;
  let node = tree.byId.get(view.mapId);
  while (node && node.parentId !== null) node = tree.byId.get(node.parentId);
  return node?.map.id ?? null;
}

/** The camera in `to` that shows what `camera` shows in `from`; null when they share no ground. */
export function sameGround(
  tree: MapTree,
  from: TreeView,
  camera: ViewCamera,
  to: TreeView,
): ViewCamera | null {
  const world = worldOf(tree, from);
  const [a, b] = [worldToView(tree, from), worldToView(tree, to)];
  if (!a || !b || world === null || world !== worldOf(tree, to)) return null;
  const over = multiply(b, invert(a));
  const center = apply(over, camera.center);
  const zoom = camera.zoom - Math.log2(scaleOf(over));
  return [...center, zoom].every(Number.isFinite) ? { center, zoom } : null;
}
