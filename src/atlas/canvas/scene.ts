/**
 * The scene (R-123, ADR-0010): which maps are on screen, where, and how visible. Pure: no
 * React, no Leaflet, no page.
 *
 * One canvas: the maps round the current one, beside it and inside it are all in one list,
 * each at its place on screen. The current map (the view) is only the ruler. Nothing here
 * depends on which map that is, only on the ground under the camera, so a zoom handoff,
 * which keeps the ground, gives the same list before and after. Keep it that way: a rule
 * that asks "is this the current map?" is a jump on screen.
 *
 * How a map appears, by its own zoom (log2 of screen px per map px):
 * - The picture of a map inside another fades in over `FADE_LEVELS` and is whole
 *   `WHOLE_BEFORE` below the zoom at which a zoom out leaves it, so well before a zoom in
 *   enters it. A map on the ocean always shows its picture.
 * - Its mark (outline and sign) goes as the picture comes in, and its name a little later.
 *   Marks come with the map they lie on, once that is large enough to be the current one.
 * - With reduced motion each is there or not.
 *
 * What is off screen (`MARGIN` of a screen away), smaller than `TINY_PX` or larger than
 * `HUGE_PX` is left out, and at most `MAX_MAPS` pictures are in it.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Point } from "../content/schema";
import {
  childToParent,
  mapToOcean,
  zoomOffset,
  type MapTree,
  type MapTreeNode,
} from "../ocean/mapTree";
import {
  enterZoom,
  leaveZoom,
  type TreeView,
  type ViewCamera,
  type Viewport,
} from "../ocean/zoomHandoff";
import { SMALL_MAP_SIDE } from "../assets/imageEncoding";
import type { Box } from "./canvasGeometry";
import { apply, invert, matrixOf, multiply, scaleOf, IDENTITY, type Matrix } from "./matrix";

/** The picture fades in over this many zoom levels, and is whole this far below the leave zoom. */
export const FADE_LEVELS = 1.5;
export const WHOLE_BEFORE = 0.25;
/** How far round the screen a map still counts as near, in screens. */
export const MARGIN = 0.3;
/** Longest side on screen, in px: smaller is no picture, larger is left out (it fades before). */
export const TINY_PX = 4;
export const HUGE_PX = 2 ** 19;
export const MAX_MAPS = 40;

/** The camera over a view: `turn` is how far the view lies turned on screen, in degrees. */
export interface SceneCamera extends ViewCamera {
  turn: number;
}

export interface SceneMap {
  id: string;
  node: MapTreeNode;
  /** The map's pixels to the view's pixels, and to the screen's (from its top left). */
  place: Matrix;
  screen: Matrix;
  /** 0 to 1. */
  picture: number;
  outline: number;
  name: number;
  /** The copies beside a map that wraps. */
  copies: number;
  /** Its picture is drawn. */
  drawn: boolean;
  /** It can be pressed: the map it lies on is there, and so is its own mark or picture. */
  marked: boolean;
  /** The small copy has enough pixels. */
  small: boolean;
}

export interface Scene {
  /** From the bottom to the top. */
  maps: SceneMap[];
  /** The ocean's pixels to the screen's; null without an ocean, or when it is far too large. */
  ocean: Matrix | null;
  /** How visible the ocean's own colours are. */
  sea: number;
}

export interface SceneOptions {
  reduceMotion?: boolean;
  /** The canvas's closest zoom, as the handoff has it. */
  maxZoom?: number;
  pixelRatio?: number;
}

/** 0 at `from` and below, 1 at `to` and above; with no motion a step halfway. */
function ramp(z: number, from: number, to: number, step: boolean): number {
  const t = (z - from) / (to - from);
  if (step) return t >= 0.5 ? 1 : 0;
  return Math.min(1, Math.max(0, t));
}

/** A map's pixels to those of the map (or ocean) it lies on. */
export function toParent(node: MapTreeNode): Matrix {
  const { map, placement } = node;
  const to = (p: Point) =>
    node.parentId !== null
      ? childToParent(map.frame!, map, p)
      : placement
        ? mapToOcean(placement, map, p)
        : p;
  return matrixOf(to, map.width, map.height);
}

/** The outermost space (the ocean, or a map without one) to a view's pixels; null for no such view. */
function worldToView(tree: MapTree, view: TreeView): Matrix | null {
  if (view.kind === "ocean") return IDENTITY;
  let node = tree.byId.get(view.mapId);
  if (!node) return null;
  let m = toParent(node);
  while (node && node.parentId !== null) {
    node = tree.byId.get(node.parentId);
    if (node) m = multiply(toParent(node), m);
  }
  return invert(m);
}

/** A view's pixels to the screen's, from its top left corner. */
export function viewToScreen(camera: SceneCamera, viewport: Viewport): Matrix {
  const k = 2 ** camera.zoom;
  const rad = (camera.turn * Math.PI) / 180;
  const [cos, sin] = camera.turn ? [k * Math.cos(rad), k * Math.sin(rad)] : [k, 0];
  const [x, y] = camera.center;
  return [
    cos,
    sin,
    -sin,
    cos,
    viewport.width / 2 - cos * x + sin * y,
    viewport.height / 2 - sin * x - cos * y,
  ];
}

/** Where one map lies in a view's pixels, on screen or not; null when either is not in the tree. */
export function placeInView(tree: MapTree, view: TreeView, id: string): Matrix | null {
  const world = worldToView(tree, view);
  let node = tree.byId.get(id);
  if (!world || !node) return null;
  let m = toParent(node);
  while (node.parentId !== null) {
    node = tree.byId.get(node.parentId);
    if (!node) return null;
    m = multiply(toParent(node), m);
  }
  return multiply(world, m);
}

/** All of a map's pictures: they can reach past its edge (R-122). */
export function pictureBox({ map }: MapTreeNode): Box {
  const l = map.layers;
  return {
    minX: Math.min(0, ...l.map((p) => p.x)),
    minY: Math.min(0, ...l.map((p) => p.y)),
    maxX: Math.max(map.width, ...l.map((p) => p.x + p.width)),
    maxY: Math.max(map.height, ...l.map((p) => p.y + p.height)),
  };
}

function onScreen(m: Matrix, b: Box): Box {
  const at = [
    apply(m, [b.minX, b.minY]),
    apply(m, [b.maxX, b.minY]),
    apply(m, [b.maxX, b.maxY]),
    apply(m, [b.minX, b.maxY]),
  ];
  const xs = at.map((p) => p[0]);
  const ys = at.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/** The part of the near area a box covers, in px²; 0 for one that is not near. */
function nearArea(b: Box, vp: Viewport): number {
  const [mx, my] = [vp.width * MARGIN, vp.height * MARGIN];
  const w = Math.min(b.maxX, vp.width + mx) - Math.max(b.minX, -mx);
  const h = Math.min(b.maxY, vp.height + my) - Math.max(b.minY, -my);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Fades what is about to be left out for its size. */
const notHuge = (side: number, step: boolean) =>
  side >= HUGE_PX ? 0 : 1 - ramp(Math.log2(side), Math.log2(HUGE_PX) - 1, Math.log2(HUGE_PX), step);

const EMPTY: Scene = { maps: [], ocean: null, sea: 0 };

/** The scene for a camera. Without a sized screen: only the maps at the view itself, all whole. */
export function sceneFor(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  { reduceMotion: step = false, maxZoom = 4, pixelRatio = 1 }: SceneOptions = {},
): Scene {
  const world = worldToView(tree, view);
  if (!world) return EMPTY;
  if (view.kind === "ocean" && !tree.ocean) return EMPTY;
  const sized = viewport.width > 0 && viewport.height > 0 && Number.isFinite(camera.zoom);
  if (!sized) return unsized(tree, view, world);
  const toScreen = viewToScreen(camera, viewport);
  const opts = { maxZoom };
  const found: { map: SceneMap; area: number }[] = [];

  /** `room`: how visible the marks on the parent are; `below`: how visible the parent's picture. */
  const visit = (node: MapTreeNode, parent: Matrix, room: number, below: number) => {
    const place = multiply(parent, toParent(node));
    const screen = multiply(toScreen, place);
    const zoom = Math.log2(scaleOf(screen));
    if (!Number.isFinite(zoom)) return;
    const top = node.parentId === null;
    const leave = leaveZoom(tree, node, viewport, opts);
    const whole = leave - WHOLE_BEFORE;
    const seen = top ? 1 : below * ramp(zoom, whole - FADE_LEVELS, whole, step);
    const box = onScreen(screen, pictureBox(node));
    const area = nearArea(box, viewport);
    const side = Math.max(node.map.width, node.map.height) * 2 ** zoom;
    const picture = side < TINY_PX ? 0 : seen * notHuge(side, step);
    const outline = top ? 0 : room * (1 - seen);
    const enter = enterZoom(tree, node, viewport, opts);
    const entered = enter === null ? null : enter + offsetIn(node);
    // The name of a map on the ocean stays until it is about to fill the screen.
    const nameGone = top ? (entered ?? leave) - 0.05 : leave - 0.1;
    const name = room && room * (1 - ramp(zoom, nameGone - 0.5, nameGone, step));
    const longest = Math.max(
      0,
      ...node.map.layers.flatMap((l) => (l.small ? [Math.max(l.width, l.height)] : [])),
    );
    if (area > 0) {
      found.push({
        area,
        map: {
          id: node.map.id,
          node,
          place,
          screen,
          picture,
          outline,
          name,
          copies: node.map.wrapX ? wrapSeen(node, zoom, viewport, step, !!tree.ocean) : 0,
          drawn: picture > 0,
          marked: room > 0 && (picture > 0 || outline > 0 || name > 0),
          small: longest > 0 && longest * 2 ** zoom * pixelRatio <= SMALL_MAP_SIDE,
        },
      });
    }
    // Nothing on this map can be seen: nor can what lies in it.
    if (seen === 0) return;
    const inside = seen * (top && !tree.ocean ? 1 : ramp(zoom, leave - 0.75, leave - 0.25, step));
    for (const child of node.children) visit(child, place, inside, seen);
  };
  for (const root of shownRoots(tree, view)) visit(root, world, tree.ocean ? 1 : 0, 1);

  // The largest on screen first, when there are more than the page should hold.
  const drawn = found.filter((f) => f.map.drawn).sort((a, b) => b.area - a.area);
  for (const f of drawn.slice(MAX_MAPS)) f.map.drawn = false;
  const ocean = tree.ocean ? multiply(toScreen, world) : null;
  const seaSide = tree.ocean
    ? Math.max(tree.ocean.tint?.width ?? 0, tree.ocean.tint?.height ?? 0)
    : 0;
  const sea = ocean ? notHuge(Math.max(1, seaSide * scaleOf(ocean)), step) : 0;
  return {
    maps: found.map((f) => f.map).filter((m) => m.drawn || m.marked),
    ocean: sea > 0 ? ocean : null,
    sea,
  };
}

/** Without an ocean each top-level map is a world of its own. */
function shownRoots(tree: MapTree, view: TreeView): MapTreeNode[] {
  if (tree.ocean) return tree.roots;
  let node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  while (node && node.parentId !== null) node = tree.byId.get(node.parentId);
  return node ? [node] : [];
}

/** A child's zoom minus its parent's; for a top-level map, minus the ocean's. */
function offsetIn(node: MapTreeNode): number {
  if (node.parentId !== null) return zoomOffset(node.map, node.map.frame!);
  return node.placement ? Math.log2(node.placement.scale) : 0;
}

/**
 * The copies left and right of a map that wraps. On the ocean they would lie over what is
 * beside the map, so they come only as the map comes to fill the screen.
 */
function wrapSeen(
  node: MapTreeNode,
  zoom: number,
  vp: Viewport,
  step: boolean,
  ocean: boolean,
): number {
  if (!ocean) return 1;
  const fill = Math.log2(Math.min(vp.width, vp.height) / Math.min(node.map.width, node.map.height));
  return ramp(zoom, fill - 0.6, fill - 0.1, step);
}

function unsized(tree: MapTree, view: TreeView, world: Matrix): Scene {
  const at = (node: MapTreeNode, drawn: boolean): SceneMap => {
    const place = placeInView(tree, view, node.map.id) ?? IDENTITY;
    return {
      id: node.map.id,
      node,
      place,
      screen: place,
      picture: 1,
      outline: drawn ? 0 : 1,
      name: 1,
      copies: 1,
      drawn,
      marked: !drawn || view.kind === "ocean",
      small: view.kind === "ocean",
    };
  };
  const here = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  const maps = here
    ? [at(here, true), ...here.children.map((c) => at(c, false))]
    : tree.roots.map((r) => at(r, true));
  return { maps, ocean: tree.ocean ? world : null, sea: 1 };
}
