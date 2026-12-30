/**
 * Which sound plays where (R-123). Pure: no React, no Leaflet map, no audio.
 *
 * Of all sounds in the atlas whose place holds the middle of the screen and fills at least half of
 * it (any size at the closest zoom), the one that is smallest on screen plays; else the ocean's own;
 * else none. It asks every map, never "is this the current one?", and measures on the screen: a
 * handoff moves nothing there, so one hears nothing of it.
 */
import { CANVAS_MAX_ZOOM } from "@/atlas/canvas/OceanZoomLimit";
import { apply, multiply } from "@/atlas/canvas/matrix";
import { placeInView, shownRoots, viewToScreen, type SceneCamera } from "@/atlas/canvas/scene";
import { closestAt } from "@/atlas/canvas/zoomAnchor";
import type { MapDocument, Point, SoundArea, SoundBed } from "@/atlas/content/schema";
import {
  type BBox,
  bboxOf,
  pointInPolygon,
  rectArea,
  rectIntersectArea,
} from "@/atlas/geometry/polygon";
import type { MapTree, MapTreeNode } from "@/atlas/ocean/mapTree";
import type { TreeView, Viewport } from "@/atlas/ocean/zoomHandoff";
import type { PlayBed } from "@/atlas/sound/AudioEngine";

export interface PreparedArea {
  id: string;
  points: Point[];
  bbox: BBox;
  bboxArea: number;
  bed: SoundBed;
}

/** Fraction of the screen an area must cover before it can play. */
export const FILL_MIN = 0.5;
/** Stickiness: the active area is kept until coverage falls below FILL_MIN×this. */
export const HYSTERESIS = 0.85;
/** Two sizes on screen this close (relative) are the same: a handoff's arithmetic isn't exact. */
const SAME_SIZE = 1e-6;
/** Leaflet's zooms are rarely whole numbers. */
const ZOOM_SLACK = 0.01;

/** The shape a sound plays in: its own, or its region's. Null for one without an area. */
function areaPoints(map: MapDocument, a: SoundArea): Point[] | null {
  const points = a.points ?? map.regions?.find((r) => r.id === a.regionId)?.points;
  return points && points.length >= 3 ? points : null;
}

export function prepareAreas(map: MapDocument): PreparedArea[] {
  const out: PreparedArea[] = [];
  for (const a of map.soundscape?.areas ?? []) {
    const points = areaPoints(map, a);
    if (!points) continue;
    const bbox = bboxOf(points);
    if (!bbox) continue;
    out.push({ id: a.id, points, bbox, bboxArea: rectArea(bbox), bed: a.bed });
  }
  return out;
}

/** A viewport rectangle in map coords (same shape as a BBox). */
export type ViewRect = BBox;

/**
 * The active bed = the smallest eligible area whose polygon contains the screen
 * centre and which covers at least FILL_MIN of the screen, or any part of it
 * when the view can't zoom in closer (`closest`): a small place fills no more
 * of a big screen than that. Nesting falls out of
 * "smallest wins". Hysteresis keeps the previous winner sticky at the boundary.
 * Pure: callers pass plain numbers.
 */
export function selectActiveBed(
  areas: Omit<PreparedArea, "bed">[],
  cx: number,
  cy: number,
  view: ViewRect,
  prevId: string | null,
  closest = false,
): string | null {
  const viewArea = rectArea(view);
  if (viewArea <= 0) return prevId;

  const coverage = (a: Omit<PreparedArea, "bed">) => rectIntersectArea(a.bbox, view) / viewArea;
  const contains = (a: Omit<PreparedArea, "bed">) => pointInPolygon(cx, cy, a.points);

  const eligible = areas.filter((a) => contains(a) && (closest || coverage(a) >= FILL_MIN));

  if (eligible.length === 0) {
    // Dead-band: keep the previous winner if it is still close to eligible.
    const prev = prevId ? areas.find((a) => a.id === prevId) : undefined;
    if (prev && contains(prev) && coverage(prev) >= FILL_MIN * HYSTERESIS) return prevId;
    return null;
  }

  const least = Math.min(...eligible.map((a) => a.bboxArea));
  const smallest = eligible.filter((a) => a.bboxArea <= least * (1 + SAME_SIZE)).map((a) => a.id);
  // Keep the previous winner if nothing strictly smaller has become eligible,
  // so equal-size siblings don't flicker as the camera nudges across a border.
  return prevId && smallest.includes(prevId) ? prevId : smallest.sort()[0];
}

/** One map's sound at its place, in the map's pixels. */
export interface PlacedSound {
  /** `<map id>/<index>`: ids of areas are only their own on one map. */
  key: string;
  node: MapTreeNode;
  points: Point[];
  bed: PlayBed;
}

export interface AtlasSounds {
  places: PlacedSound[];
  /** What plays where no place does. */
  ocean: PlayBed | null;
}

const OCEAN_KEY = "ocean";

/** How loud in the end: the bed's own loudness times its map's (or the ocean's, which is the usual). */
const playBed = ({ src, srcFallback, gain }: SoundBed, mapGain = 0.6): PlayBed => ({
  src,
  ...(srcFallback && { srcFallback }),
  gain: Math.min(1, gain ?? 0.7) * mapGain,
});

/** Every sound of the atlas. A map with its sounds turned off adds none. */
export function atlasSounds(tree: MapTree): AtlasSounds {
  const places: PlacedSound[] = [];
  for (const node of tree.byId.values()) {
    const { map } = node;
    if (map.soundscape?.enabled === false) continue;
    map.soundscape?.areas?.forEach((a, i) => {
      const points = areaPoints(map, a);
      if (!points) return;
      const bed = playBed(a.bed, map.soundscape?.masterGain);
      places.push({ key: `${map.id}/${i}`, node, points, bed });
    });
  }
  return { places, ocean: tree.ocean?.sound ? playBed(tree.ocean.sound.bed) : null };
}

/** The maps from this one out to its top-level map. */
function outward(tree: MapTree, node: MapTreeNode | undefined): MapTreeNode[] {
  const out: MapTreeNode[] = [];
  for (let n = node; n; n = n.parentId === null ? undefined : tree.byId.get(n.parentId)) {
    out.push(n);
  }
  return out;
}

/**
 * A map's pixels to the screen's; null where its sounds can't be heard: it lies in another world, or
 * inside a map while the middle of the screen is not on it (a shape drawn too large in a tavern is
 * not heard in the street).
 */
function heardAt(
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  node: MapTreeNode,
) {
  // Without an ocean every top-level map is a world of its own.
  const root = outward(tree, node).at(-1);
  const place = shownRoots(tree, view).some((r) => r === root)
    ? placeInView(tree, view, node.map.id)
    : null;
  if (!place) return null;
  const screen = multiply(viewToScreen(camera, viewport), place);
  if (node.parentId === null) return screen;
  const { width: w, height: h } = node.map;
  const edge = ([[0, 0], [w, 0], [w, h], [0, h]] as Point[]).map((p) => apply(screen, p)); // prettier-ignore
  return pointInPolygon(viewport.width / 2, viewport.height / 2, edge) ? screen : null;
}

/**
 * What plays with this camera over `view`, or null for silence. `prevKey` is the last answer's: it
 * holds on a little below the half. A canvas without a size keeps it.
 */
export function soundAt(
  sounds: AtlasSounds,
  tree: MapTree,
  view: TreeView,
  camera: SceneCamera,
  viewport: Viewport,
  prevKey: string | null,
): { key: string; bed: PlayBed } | null {
  const of = (key: string | null) => {
    if (key === null) return null;
    const bed = key === OCEAN_KEY ? sounds.ocean : sounds.places.find((p) => p.key === key)?.bed;
    return bed ? { key, bed } : null;
  };
  const { width, height } = viewport;
  if (!(width > 0 && height > 0)) return of(prevKey);

  const screens = new Map<MapTreeNode, ReturnType<typeof heardAt>>();
  const areas = sounds.places.flatMap(({ key, node, points }) => {
    if (!screens.has(node)) screens.set(node, heardAt(tree, view, camera, viewport, node));
    const screen = screens.get(node);
    if (!screen) return [];
    const shape = points.map((p) => apply(screen, p));
    const bbox = bboxOf(shape)!;
    return [{ id: key, points: shape, bbox, bboxArea: rectArea(bbox) }];
  });
  const size = { x: width, y: height };
  const closest = closestAt(tree, view, camera.center, size, CANVAS_MAX_ZOOM);
  const key = selectActiveBed(
    areas,
    width / 2,
    height / 2,
    { minX: 0, minY: 0, maxX: width, maxY: height },
    prevKey,
    camera.zoom >= closest - ZOOM_SLACK,
  );
  return of(key ?? OCEAN_KEY);
}

/** Whether anything can sound here, for the invite: on this map, on one round it, or everywhere. */
export function canSoundAt(sounds: AtlasSounds, tree: MapTree, view: TreeView): boolean {
  if (sounds.ocean) return true;
  if (view.kind === "ocean") return false;
  const here = outward(tree, tree.byId.get(view.mapId));
  return sounds.places.some((p) => here.includes(p.node));
}
