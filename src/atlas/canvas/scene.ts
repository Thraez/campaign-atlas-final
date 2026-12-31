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
 * - Its mark (outline and sign) goes as the picture comes in, and its name a little later. The
 *   sign of a map on the ocean goes as it comes to fill the screen, before it can be the current one.
 *   Marks come with the map they lie on, once that is large enough to be the current one.
 * - What lies on a map (its areas and routes) comes over the last level before the leave zoom,
 *   and goes as the pictures of the maps inside come to cover the screen. Its pins and names
 *   have zooms of their own (`names.ts`).
 * - With reduced motion each is there or not.
 *
 * What is off screen (`MARGIN` of a screen away), smaller than `TINY_PX` or larger than
 * `HUGE_PX` is left out, and at most `MAX_MAPS` pictures are in it.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { MapLayer, Point } from "../content/schema";
import { childToParent, mapToOcean, type MapTree, type MapTreeNode } from "../ocean/mapTree";
import {
  HUGE_PX,
  leaveZoom,
  mapFitZoom,
  offsetOf,
  type TreeView,
  type ViewCamera,
  type Viewport,
} from "../ocean/zoomHandoff";
import { smallMapSide } from "../assets/imageEncoding";
import { oceanFitBox, type Box } from "./canvasGeometry";
import { apply, invert, matrixOf, multiply, scaleOf, IDENTITY, type Matrix } from "./matrix";

/** The picture fades in over this many zoom levels, and is whole this far below the leave zoom. */
export const FADE_LEVELS = 1.5;
export const WHOLE_BEFORE = 0.25;
/** The marks on a map (the maps in it) begin to come this far below its leave zoom. */
export const MARKS_BEFORE = 0.5;
/**
 * The name of a map that lies in another grows with it: from its least size while the map's longer
 * side is this share of the screen's shorter one, to its full size. That it has as it begins to go.
 */
export const NAME_GROWS: readonly [from: number, to: number] = [0.05, 0.3];
/** That name has gone by the time the map is this share: its picture says enough. */
export const NAME_GONE = 0.4;
/** It goes over this many levels, and never before the picture has come in for as many as this. */
const NAME_FADE = 0.4;
const NAME_PICTURE = 0.5;
/** While one zooms in, a whole picture is asked for this many levels before its copy is too small. */
export const WHOLE_AHEAD = 0.5;
/** How far round the screen a map still counts as near, in screens. */
export const MARGIN = 0.3;
/** Longest side on screen, in px: smaller is no picture. */
export const TINY_PX = 4;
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
  /** How far it hides the pins of the map it lies on: as its picture does, if that is there. */
  covers: number;
  outline: number;
  name: number;
  /** The name's size: 0 its least, 1 its full one. */
  grown: number;
  /** The sign beside the name: one can go in. */
  sign: number;
  /** log2 of screen px per map px; and that below which a zoom out leaves the map. */
  zoom: number;
  leave: number;
  /** The share of the screen under the pictures of the maps in it. */
  covered: number;
  /** How visible its areas and routes are. */
  detail: number;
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
  /** log2 of screen px per px of the ground: the ocean, or without one the outermost map. */
  groundZoom: number;
}

export interface SceneOptions {
  reduceMotion?: boolean;
  pixelRatio?: number;
  /** Zooming in: the small copies must do for this many levels more (`WHOLE_AHEAD`). */
  ahead?: number;
  /**
   * How far a map's picture is there, 0 to 1 (`SceneLayer` eases one that has just come): until
   * then its name stays, and so do the pins under it. All are, when left out.
   */
  loaded?: (mapId: string) => number;
}

/** 0 at `from` and below, 1 at `to` and above; with no motion a step halfway. */
export function ramp(z: number, from: number, to: number, step: boolean): number {
  if (to === -Infinity) return 1;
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
export function worldToView(tree: MapTree, view: TreeView): Matrix | null {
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

/**
 * The share of the screen that lies under `boxes`, each as far as it is seen. Where two overlap,
 * the ground counts once: the screen is cut up along all their edges.
 */
function shareCovered(boxes: readonly { box: Box; seen: number }[], vp: Viewport): number {
  const cuts = (max: number, ends: number[]) =>
    [...new Set([0, max, ...ends.map((v) => Math.min(max, Math.max(0, v)))])].sort((a, b) => a - b);
  const xs = cuts(vp.width, boxes.flatMap(({ box }) => [box.minX, box.maxX])); // prettier-ignore
  const ys = cuts(vp.height, boxes.flatMap(({ box }) => [box.minY, box.maxY])); // prettier-ignore
  let sum = 0;
  for (let i = 1; i < xs.length; i++) {
    const [x0, x1] = [xs[i - 1], xs[i]];
    const across = boxes.filter(({ box }) => box.minX <= x0 && box.maxX >= x1);
    for (let j = 1; across.length > 0 && j < ys.length; j++) {
      const [y0, y1] = [ys[j - 1], ys[j]];
      let free = 1;
      for (const { box, seen } of across) if (box.minY <= y0 && box.maxY >= y1) free *= 1 - seen;
      sum += (1 - free) * (x1 - x0) * (y1 - y0);
    }
  }
  return Math.min(1, sum / (vp.width * vp.height));
}

/** Fades what is about to be left out for its size. */
const notHuge = (side: number, step: boolean) =>
  side >= HUGE_PX ? 0 : 1 - ramp(Math.log2(side), Math.log2(HUGE_PX) - 1, Math.log2(HUGE_PX), step);

const EMPTY: Scene = { maps: [], ocean: null, sea: 0, groundZoom: 0 };

/** The scene for a camera. Without a sized screen: only the maps at the view itself, all whole. */
export function sceneFor(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  { reduceMotion: step = false, pixelRatio = 1, ahead = 0, loaded }: SceneOptions = {},
): Scene {
  const world = worldToView(tree, view);
  if (!world) return EMPTY;
  if (view.kind === "ocean" && !tree.ocean) return EMPTY;
  const sized = viewport.width > 0 && viewport.height > 0 && Number.isFinite(camera.zoom);
  if (!sized) return unsized(tree, view, world);
  const toScreen = viewToScreen(camera, viewport);
  const found: { map: SceneMap; area: number; box: Box }[] = [];

  /** `room`: how visible the marks on the parent are; `below`: how visible the parent's picture. */
  const visit = (node: MapTreeNode, parent: Matrix, room: number, below: number) => {
    const place = multiply(parent, toParent(node));
    const screen = multiply(toScreen, place);
    const zoom = Math.log2(scaleOf(screen));
    if (!Number.isFinite(zoom)) return;
    const top = node.parentId === null;
    const leave = leaveZoom(tree, node, viewport);
    const whole = leave - WHOLE_BEFORE;
    const seen = top ? 1 : below * ramp(zoom, whole - FADE_LEVELS, whole, step);
    const box = onScreen(screen, pictureBox(node));
    const area = nearArea(box, viewport);
    const side = Math.max(node.map.width, node.map.height) * 2 ** zoom;
    const picture = side < TINY_PX ? 0 : seen * notHuge(side, step);
    const outline = top ? 0 : room * (1 - seen);
    const sign = top ? room * (1 - ramp(zoom, leave - 0.15, leave, step)) : outline;
    const look = nameLook(tree, node, zoom, viewport, step, loaded);
    const name = room && room * look.seen;
    const copied = node.map.layers.filter((l) => l.small);
    const fits = (l: MapLayer) =>
      Math.max(l.width, l.height) * 2 ** (zoom + ahead) * pixelRatio <= smallMapSide(l);
    if (area > 0) {
      found.push({
        area,
        box,
        map: {
          id: node.map.id,
          node,
          place,
          screen,
          picture,
          covers: look.there * picture + (1 - look.there) * (1 - look.bare),
          outline,
          name,
          grown: look.grown,
          sign,
          zoom,
          leave,
          covered: 0,
          detail: picture * ramp(zoom, leave - 1, leave - 0.1, step),
          copies: copiesSeen(tree, node, zoom, viewport, step),
          drawn: picture > 0,
          marked: room > 0 && (picture > 0 || outline > 0 || name > 0),
          small: copied.length > 0 && copied.every(fits),
        },
      });
    }
    // Nothing on this map can be seen: nor can what lies in it.
    if (seen === 0) return;
    const inside =
      seen * (top && !tree.ocean ? 1 : ramp(zoom, leave - MARKS_BEFORE, leave - 0.05, step));
    for (const child of node.children) visit(child, place, inside, seen);
  };
  for (const root of shownRoots(tree, view)) visit(root, world, tree.ocean ? 1 : 0, 1);

  // The largest on screen first, when there are more than the page should hold.
  const drawn = found.filter((f) => f.map.drawn).sort((a, b) => b.area - a.area);
  for (const f of drawn.slice(MAX_MAPS)) Object.assign(f.map, { drawn: false, covers: 0 });
  for (const { map } of found) {
    if (map.detail === 0) continue;
    const over = found.filter((f) => f.map.drawn && f.map.node.parentId === map.id);
    if (over.length === 0) continue;
    map.covered = shareCovered(over.map((f) => ({ box: f.box, seen: f.map.picture })), viewport); // prettier-ignore
    map.detail *= 1 - ramp(map.covered, 0.5, 0.95, step);
  }
  const ocean = tree.ocean ? multiply(toScreen, world) : null;
  const seaSide = tree.ocean
    ? Math.max(tree.ocean.tint?.width ?? 0, tree.ocean.tint?.height ?? 0)
    : 0;
  const sea = ocean ? notHuge(Math.max(1, seaSide * scaleOf(ocean)), step) : 0;
  return {
    maps: found.map((f) => f.map).filter((m) => m.drawn || m.marked),
    ocean: sea > 0 ? ocean : null,
    sea,
    groundZoom: camera.zoom + Math.log2(scaleOf(world)),
  };
}

const fitBoxes = new WeakMap<MapTree, Box | null>();
/** How far out a map on the ocean is seen: its own zoom with the whole ocean on screen. */
function outermostZoom(tree: MapTree, node: MapTreeNode, vp: Viewport): number {
  if (!fitBoxes.has(tree)) fitBoxes.set(tree, oceanFitBox(tree));
  const box = fitBoxes.get(tree);
  if (!box) return -Infinity;
  const zoom = Math.min(vp.width / (box.maxX - box.minX), vp.height / (box.maxY - box.minY));
  return Math.log2(zoom) + (offsetOf(node) ?? 0);
}

/**
 * The own zooms between which a map's name fades away. It has gone by the zoom at which a zoom out
 * leaves the map, so none ever stands over the map one is in. One exception: a map so large that
 * the whole ocean shows it closer than that has its name out there, and it goes on the way to
 * where a click into the map lands.
 *
 * That of a map in another goes much sooner: as soon as one can tell what its picture is
 * (`NAME_GONE`). From then on it shows only for the pointer and the keyboard. Not where there is
 * no picture (`pictured`): the name is all there is.
 */
export function nameFades(
  tree: MapTree,
  node: MapTreeNode,
  vp: Viewport,
  pictured = true,
): [from: number, to: number] {
  const leave = leaveZoom(tree, node, vp);
  const gone = leave - 0.1;
  if (node.parentId !== null && pictured && node.map.layers.length > 0) {
    const recognised = Math.max(
      zoomAtShare(node, NAME_GONE, vp),
      leave - WHOLE_BEFORE - FADE_LEVELS + NAME_PICTURE,
    );
    const to = Math.min(gone, recognised);
    return [to - NAME_FADE, to];
  }
  const out = node.parentId === null ? outermostZoom(tree, node, vp) : -Infinity;
  if (out < gone - 0.5) return [gone - 0.5, gone];
  const to = Math.max(gone, Math.min(out + 0.5, mapFitZoom(tree, node, vp)));
  return to > out ? [out, to] : [gone - 0.5, gone];
}

/** The own zoom at which a map's longer side is so large a share of the screen's shorter one. */
const zoomAtShare = ({ map }: MapTreeNode, share: number, vp: Viewport) =>
  Math.log2((share * Math.min(vp.width, vp.height)) / Math.max(map.width, map.height));

/** The own zooms between which the name of a map in another grows; null for one on the ocean. */
export const nameGrows = (node: MapTreeNode, vp: Viewport): [number, number] | null =>
  node.parentId === null
    ? null
    : [zoomAtShare(node, NAME_GROWS[0], vp), zoomAtShare(node, NAME_GROWS[1], vp)];

/** How large such a name is, 0 to 1: it grows as the map's side on screen does. */
export function grownAt(zoom: number, from: number, to: number): number {
  if (zoom >= to) return 1;
  return Math.max(0, (2 ** (zoom - from) - 1) / (2 ** (to - from) - 1));
}

/**
 * How a map's name looks at its own zoom: how much of it is left, and how large it is (`grown`).
 * `there`: how far its picture is there; and `bare`: how much would be left without one.
 */
export function nameLook(
  tree: MapTree,
  node: MapTreeNode,
  zoom: number,
  vp: Viewport,
  step: boolean,
  loaded?: SceneOptions["loaded"],
): { seen: number; grown: number; there: number; bare: number } {
  const grows = nameGrows(node, vp);
  const left = (pictured: boolean) => 1 - ramp(zoom, ...nameFades(tree, node, vp, pictured), step);
  const there = node.map.layers.length ? (loaded?.(node.map.id) ?? 1) : 0;
  const bare = left(false);
  return {
    seen: there * left(true) + (1 - there) * bare,
    there,
    bare,
    grown: grows ? grownAt(zoom, ...grows) : 1,
  };
}

/** The top-level maps of the world one is in. Without an ocean each is a world of its own. */
export function shownRoots(tree: MapTree, view: TreeView): MapTreeNode[] {
  if (tree.ocean) return tree.roots;
  let node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  while (node && node.parentId !== null) node = tree.byId.get(node.parentId);
  return node ? [node] : [];
}

/**
 * How visible the copies left and right of a map are, 0 for one that doesn't wrap. On the ocean
 * they would lie over what is beside the map, so they come only as the map comes to fill the screen.
 */
export function copiesSeen(
  tree: MapTree,
  node: MapTreeNode,
  zoom: number,
  vp: Viewport,
  step = false,
): number {
  if (!node.map.wrapX) return 0;
  const from = copiesFrom(tree, node, vp);
  return ramp(zoom, from, from + 0.5, step);
}

/** The own zoom of a map that wraps from which its copies begin to show. */
export function copiesFrom(tree: MapTree, node: MapTreeNode, vp: Viewport): number {
  if (!tree.ocean) return -Infinity;
  const { width, height } = node.map;
  return Math.log2(Math.min(vp.width, vp.height) / Math.min(width, height)) - 0.6;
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
      covers: 0,
      outline: drawn ? 0 : 1,
      name: 1,
      grown: 1,
      sign: drawn && view.kind === "map" ? 0 : 1,
      zoom: 0,
      leave: -Infinity,
      covered: 0,
      // Only what lies on the current map: the ocean has nothing of its own.
      detail: drawn && view.kind === "map" ? 1 : 0,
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
  return { maps, ocean: tree.ocean ? world : null, sea: 1, groundZoom: 0 };
}
