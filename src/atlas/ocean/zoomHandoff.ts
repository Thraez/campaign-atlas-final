// The zoom handoff (R-32): when zooming moves the canvas from one view of the
// map tree to another. Pure: no React, no Leaflet.
//
// Views are the ocean (v2 only) or one map. A camera is a centre in the view's
// own pixels (top-left origin) and a Leaflet zoom (log2 of screen px per view
// px). A handoff keeps the same ground under the centre at the same screen
// scale, through R-30's transforms and zoom offsets; only the view changes.
//
// The rule, with M = HANDOFF_MARGIN:
// - Enter a child map when the zoom is at least its enter zoom and the centre
//   is inside its frame (rotated). The enter zoom is the child's `enterZoom`,
//   or, with none, the zoom at which the frame's shorter side spans the
//   viewport's shorter side ("fills the shorter side"). A top-level map is
//   entered from the ocean the same way, by the fill rule (the ocean has no
//   `enterZoom`). The viewer clamps a child's enter zoom to at least M above
//   both ways into its parent: where a zoom entry lands and the parent's
//   fitted zoom (a click enter lands fitted). So a zoom never skips a level,
//   and zooming out from a fresh landing never enters a child.
// - Where two maps overlap at the centre, only the one on top (drawn last) can
//   be entered: the viewer goes into the map they are looking at.
// - Leave a map (to its parent, or to the ocean for a top-level map) when the
//   zoom drops below its leave zoom: `zoom.min`, or its fitted zoom when it has
//   none, lowered where needed so every way in lands at least M above it:
//     leave = min(zoom.min ?? fit, fit - M, enter landing - M)
//   and never more than LEAVE_ROOM below the last two.
//   where "enter landing" is the map's enter zoom moved into its own zoom.
//   The fitted zoom covers a click enter, which lands fitted; it is also never
//   above the fill-rule landing.
// - Hysteresis: a zoom enter lands at least M above the leave zoom, and a zoom
//   leave lands more than M below the enter zoom, so neither can flip back
//   until the user zooms M the other way. M is half a zoom level.
// - Direction: a zoom in only enters, a zoom out only leaves (when the caller
//   says which way the zoom went). One exception (R-123): a zoom in beside the map,
//   on what lies round it, goes to the parent, and from there into a map beside it.
// - Zoom limits: an enter zoom is lowered to `ENTER_MAX_ZOOM`, or to where the
//   ground round the map begins to go for its size, and a leave zoom raised just
//   above the canvas's min zoom, so every map can be entered and left. The canvas
//   lets a zoom go that far over the map inside (`viewZoomLimits`), closer than
//   over open ground. A handed-over zoom outside the limits is clamped by the
//   canvas; the centre keeps its ground, only the scale steps.
// - A v1 tree (no ocean) never leaves its top-level map.
// - A big gesture can cross several thresholds; the steps chain (ocean to a
//   grandchild in one pinch) and the result is always a view `nextView` then
//   leaves alone.

import type { Point } from "../content/schema";
import {
  childToParent,
  mapToOcean,
  oceanToMap,
  oceanZoomOffset,
  parentToChild,
  worldTurn,
  zoomOffset,
  type MapSize,
  type MapTree,
  type MapTreeNode,
} from "./mapTree";

/** What the canvas shows: the ocean or one map of the tree. */
export type TreeView = { kind: "ocean" } | { kind: "map"; mapId: string };

/** A camera in a view's own pixels and Leaflet zoom. */
export interface ViewCamera {
  center: Point;
  zoom: number;
}

/** The canvas's size on screen, in px. */
export interface Viewport {
  width: number;
  height: number;
}

/** Optional context from the canvas. */
export interface HandoffOptions {
  /** Which way the settled zoom went: "in" only enters, "out" only leaves. */
  direction?: "in" | "out";
  /** The canvas's floor. */
  minZoom?: number;
}

/**
 * The closest zoom a map in another can be entered at, whatever it asks for (R-125): there a town
 * 10 px wide fills a screen 1440 px high. Its picture, pins and names come in by the enter zoom
 * too, so this is no option: all of the canvas has to go by the same one. How close one gets over
 * open ground is `CANVAS_MAX_ZOOM`, or the map's own `zoom.max`.
 */
export const ENTER_MAX_ZOOM = 7.2;
/** But never less than this for a large map: the limit for all maps until R-125. */
const ENTER_LEAST = 4;

/** A map whose longest side is this many px on screen is left out; from half of it on it fades (`scene.ts`). */
export const HUGE_PX = 2 ** 19;

/** How far above the min zoom a clamped leave zoom sits, so zooming to the min leaves. */
const LIMIT_EPSILON = 1e-3;

export type HandoffResult =
  { kind: "stay" } | { kind: "handoff"; view: TreeView; camera: ViewCamera };

/** The hysteresis band, in zoom levels (log2): half a level. */
export const HANDOFF_MARGIN = 0.5;

/** How far below its usual leave zoom a map's own `zoom.min` can keep it: past that it is a stamp. */
const LEAVE_ROOM = 0.5;

/** Enough for any real tree's depth, twice over; a guard, never reached in practice. */
const MAX_STEPS = 32;

const STAY: HandoffResult = { kind: "stay" };

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * `ENTER_MAX_ZOOM` for the maps in this one: lower for a large one, whose picture would be fading
 * for its size before that of the map inside is whole (`WHOLE_BEFORE` in `scene.ts`, at least
 * `HANDOFF_MARGIN` further out than the enter zoom).
 */
function enterLimit(parent: MapSize): number {
  const fades = Math.log2(HUGE_PX / 2 / Math.max(parent.width, parent.height));
  return Math.min(ENTER_MAX_ZOOM, Math.max(ENTER_LEAST, fades + HANDOFF_MARGIN));
}

/** The zoom that fits a `w` x `h` area whole in the viewport. */
function fitZoom(w: number, h: number, vp: Viewport): number {
  return Math.log2(Math.min(vp.width / w, vp.height / h));
}

/** The zoom that fits a whole map in the viewport, as it lies in the world: turned or not. */
export function mapFitZoom(tree: MapTree, node: MapTreeNode, vp: Viewport): number {
  const { width: w, height: h } = node.map;
  const turn = (worldTurn(tree, node) * Math.PI) / 180;
  if (!turn) return fitZoom(w, h, vp);
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  return fitZoom(w * cos + h * sin, w * sin + h * cos, vp);
}

/** The zoom at which a `w` x `h` area's shorter side spans the viewport's shorter side. */
function fillZoom(w: number, h: number, vp: Viewport): number {
  return Math.log2(Math.min(vp.width, vp.height) / Math.min(w, h));
}

/** A child's zoom minus its parent's zoom (or a top-level map's minus the ocean's). */
export function offsetOf(node: MapTreeNode): number | null {
  if (node.parentId !== null) return node.map.frame ? zoomOffset(node.map, node.map.frame) : null;
  return node.placement ? oceanZoomOffset(node.map, node.placement) : null;
}

/** The authored (or fill-rule) enter zoom, before the viewer's clamp. */
function ownEnterZoom(node: MapTreeNode, vp: Viewport): number | null {
  const { map } = node;
  if (node.parentId !== null) {
    if (!map.frame) return null;
    if (finite(map.enterZoom)) return map.enterZoom;
    return fillZoom(map.frame.width, map.frame.height, vp);
  }
  if (!node.placement) return null;
  const s = node.placement.scale;
  return fillZoom(map.width * s, map.height * s, vp);
}

/**
 * The zoom, in the parent's (or the ocean's) zoom, at which the node is
 * entered. A child is never entered below M above where a zoom entry lands on
 * its parent: the fill landing depends on the screen, so an authored
 * `enterZoom` can sit at or below it on a large screen, and the zoom would
 * skip the parent.
 */
export function enterZoom(tree: MapTree, node: MapTreeNode, vp: Viewport): number | null {
  const own = ownEnterZoom(node, vp);
  if (own === null) return null;
  let z = own;
  const parent = node.parentId !== null ? tree.byId.get(node.parentId) : undefined;
  if (parent) {
    // Both ways into the parent: a zoom entry, and a click entry (fitted).
    const landing = landingZoom(tree, parent, vp);
    const fit = mapFitZoom(tree, parent, vp);
    z = Math.max(z, Math.max(landing ?? fit, fit) + HANDOFF_MARGIN);
  }
  return Math.min(z, parent ? enterLimit(parent.map) : ENTER_MAX_ZOOM);
}

/** Where a zoom entry lands on the node, in its own zoom. */
function landingZoom(tree: MapTree, node: MapTreeNode, vp: Viewport): number | null {
  const enter = enterZoom(tree, node, vp);
  const off = offsetOf(node);
  return enter === null || off === null ? null : enter + off;
}

/**
 * The zoom, in the map's own zoom, below which the canvas leaves it; -Infinity
 * when it can't be left (a v1 top-level map, or one with nowhere to go).
 */
export function leaveZoom(
  tree: MapTree,
  node: MapTreeNode,
  vp: Viewport,
  opts: Pick<HandoffOptions, "minZoom"> = {},
): number {
  if (node.parentId === null && !tree.ocean) return -Infinity;
  const off = offsetOf(node);
  const enter = enterZoom(tree, node, vp);
  if (off === null || enter === null) return -Infinity;
  const fit = mapFitZoom(tree, node, vp);
  const z = node.map.zoom;
  const last = Math.min(fit, enter + off) - HANDOFF_MARGIN;
  const leave = z && finite(z.min) ? Math.max(Math.min(z.min, last), last - LEAVE_ROOM) : last;
  return finite(opts.minZoom) ? Math.max(leave, opts.minZoom + LIMIT_EPSILON) : leave;
}

function inside(size: MapSize, p: Point): boolean {
  return p[0] >= 0 && p[1] >= 0 && p[0] <= size.width && p[1] <= size.height;
}

/** Whether a map's ground, with the copies beside it when it wraps, holds the point. */
function onMap(map: MapTreeNode["map"], p: Point): boolean {
  const w = map.width;
  return inside(map, map.wrapX && p[0] >= -w && p[0] <= 2 * w ? [((p[0] % w) + w) % w, p[1]] : p);
}

type Step = { view: TreeView; camera: ViewCamera };

/** Into the one of `nodes` that lies on top at the centre: the last one drawn there. */
function enterTop(
  tree: MapTree,
  nodes: readonly MapTreeNode[],
  camera: ViewCamera,
  vp: Viewport,
): Step | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    const enter = enterZoom(tree, node, vp);
    const off = offsetOf(node);
    if (enter === null || off === null) continue;
    const { map } = node;
    const center =
      node.parentId !== null
        ? parentToChild(map.frame!, map, camera.center)
        : oceanToMap(node.placement!, map, camera.center);
    if (!inside(map, center)) continue;
    // One lying under it is not entered in its place, however large it is.
    if (camera.zoom < enter) return null;
    return { view: { kind: "map", mapId: map.id }, camera: { center, zoom: camera.zoom + off } };
  }
  return null;
}

function step(
  tree: MapTree,
  view: TreeView,
  camera: ViewCamera,
  vp: Viewport,
  opts: HandoffOptions,
): Step | null {
  const canEnter = opts.direction !== "out";
  if (view.kind === "ocean") {
    if (!tree.ocean || !canEnter) return null;
    return enterTop(tree, tree.roots, camera, vp);
  }
  const node = tree.byId.get(view.mapId);
  if (!node) return null;
  const leaves =
    opts.direction === "in"
      ? (node.parentId !== null || !!tree.ocean) && !onMap(node.map, camera.center)
      : camera.zoom < leaveZoom(tree, node, vp, opts);
  if (leaves) {
    const off = offsetOf(node)!;
    const zoom = camera.zoom - off;
    if (node.parentId !== null) {
      const center = childToParent(node.map.frame!, node.map, camera.center);
      return { view: { kind: "map", mapId: node.parentId }, camera: { center, zoom } };
    }
    const center = mapToOcean(node.placement!, node.map, camera.center);
    return { view: { kind: "ocean" }, camera: { center, zoom } };
  }
  if (!canEnter) return null;
  return enterTop(tree, node.children, camera, vp);
}

/**
 * Where a settled camera should be shown: "stay", or the view to hand over to
 * and its camera, showing the same ground. Never throws; a view the tree
 * can't show, a non-finite camera or an empty viewport stays. `opts` carries
 * the zoom's direction and the canvas's zoom limits (see the rule above).
 */
export function nextView(
  tree: MapTree,
  view: TreeView,
  camera: ViewCamera,
  viewport: Viewport,
  opts: HandoffOptions = {},
): HandoffResult {
  if (
    !finite(camera.zoom) ||
    !finite(camera.center[0]) ||
    !finite(camera.center[1]) ||
    !finite(viewport.width) ||
    !finite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return STAY;
  }
  let cur: Step = { view, camera };
  let moved = false;
  for (let i = 0; i < MAX_STEPS; i++) {
    const s = step(tree, cur.view, cur.camera, viewport, opts);
    if (!s) break;
    cur = s;
    moved = true;
  }
  return moved ? { kind: "handoff", view: cur.view, camera: cur.camera } : STAY;
}
