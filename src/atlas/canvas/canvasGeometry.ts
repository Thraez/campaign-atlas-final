// What the shared canvas draws where (R-31). Pure: no React, no Leaflet.
//
// Every view is a flat pixel space with a top-left origin: the ocean's pixels
// for the ocean view, a map's pixels for a map view. Leaflet's FlatCRS puts
// pixel (x, y) at lat = viewHeight - y, lng = x.

import type { CSSProperties } from "react";
import type { MapDocument, OceanPlacement, Point, SoftEdge } from "../content/schema";
import { mapToOcean, type MapTree } from "../ocean/mapTree";

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Leaflet pane for the canvas's own pictures: below every vector and marker a caller adds. */
export const CANVAS_IMAGE_PANE = "tilePane";

export type LatLngTuple = [number, number];

/** A view pixel as a Leaflet [lat, lng]. */
export const toLatLng = (viewHeight: number, p: Point): LatLngTuple => [viewHeight - p[1], p[0]];

/** A Leaflet lat/lng as a view pixel. */
export const fromLatLng = (viewHeight: number, ll: { lat: number; lng: number }): Point => [
  ll.lng,
  viewHeight - ll.lat,
];

export function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/** A box's centre: where a fit of it puts the camera. */
export const boxCentre = (b: Box): Point => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];

/** A box as Leaflet bounds in a view `viewHeight` tall. */
export function boxBounds(viewHeight: number, b: Box): [LatLngTuple, LatLngTuple] {
  return [
    [viewHeight - b.maxY, b.minX],
    [viewHeight - b.minY, b.maxX],
  ];
}

/**
 * Whether a map's pictures run over into the sea (R-122): then nothing draws
 * its rectangle, neither an outline nor paper.
 */
export const isBlended = (map: Pick<MapDocument, "layers">): boolean =>
  map.layers.some((l) => l.blended === true);

/** How a strip that fades comes in (`landEdge.ts`), at each quarter of it. */
const COMES_IN = [0, 0.16, 0.5, 0.84, 1];

/**
 * The style of a map whose one picture has a soft edge: a mask, which costs nothing to make or to
 * load. It is for the map's box: on the picture itself, the browser would draw that less sharp.
 * So none for a picture that reaches past the box, or a map with copies beside it: it would cut them.
 */
export function softEdgeStyle({
  layers,
  width,
  height,
  wrapX,
}: Pick<MapDocument, "layers" | "width" | "height" | "wrapX">): CSSProperties | undefined {
  const l = layers.length === 1 ? layers[0] : undefined;
  const edge = l?.softEdge;
  if (!edge || wrapX) return undefined;
  if (Math.min(l.x, l.y, width - l.x - l.width, height - l.y - l.height) < -0.5) return undefined;
  const pc = (n: number) => `${+(n * 100).toFixed(2)}%`;
  /** `at`, `size`: where the picture lies on the map, in parts of it. */
  const over = (way: string, [from, to]: [number, number], at: number, size: number) => {
    const stops = COMES_IN.map((a, i) => ({ a, at: from + ((to - from) * i) / 4 }));
    const all = [...stops, ...stops.map((s) => ({ a: s.a, at: 1 - s.at })).reverse()];
    return `linear-gradient(to ${way}, ${all.map((s) => `rgb(0 0 0 / ${s.a}) ${pc(at + s.at * size)}`).join(", ")})`;
  };
  return {
    maskImage: `${over("right", edge.x, l.x / width, l.width / width)}, ${over("bottom", edge.y, l.y / height, l.height / height)}`,
    maskComposite: "intersect",
  };
}

/** How far a box that is centred on a spot must move to be whole on a screen, along one side of it. */
function shiftAlong(min: number, max: number, size: number): number {
  if (max - min > size - 2 * SCREEN_AIR) return 0;
  return Math.max(0, SCREEN_AIR - min) + Math.min(0, size - SCREEN_AIR - max);
}
const SCREEN_AIR = 6;

/** The way a name must move to be whole on the screen. One whose spot is off it goes with its spot. */
export function shiftOntoScreen(
  box: Box,
  [x, y]: Point,
  screen: { width: number; height: number },
): Point {
  if (x < 0 || y < 0 || x > screen.width || y > screen.height) return [0, 0];
  return [
    shiftAlong(box.minX, box.maxX, screen.width),
    shiftAlong(box.minY, box.maxY, screen.height),
  ];
}

/** The nearest spot to `at` that is on the screen and in the box round `corners`; null if none is. */
export function nearestInView(
  [x, y]: Point,
  corners: Point[],
  screen: { width: number; height: number },
): Point | null {
  const near = (v: number, side: 0 | 1, size: number) => {
    const on = corners.map((c) => c[side]);
    const [min, max] = [Math.max(0, Math.min(...on)), Math.min(size, Math.max(...on))];
    return min > max ? null : Math.min(max, Math.max(min, v));
  };
  const [to, down] = [near(x, 0, screen.width), near(y, 1, screen.height)];
  return to === null || down === null ? null : [to, down];
}

/** A top-level map's four corners on the ocean (TL, TR, BR, BL), turned about its centre. */
export function placementCorners(
  placement: OceanPlacement,
  map: Pick<MapDocument, "width" | "height">,
): Point[] {
  const { width: w, height: h } = map;
  const corners: Point[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  return corners.map((c) => mapToOcean(placement, map, c));
}

/**
 * Sea around the placed maps in the ocean's fit (R-37): this fraction of the
 * box's width and height on every side, so no map touches the canvas edge or
 * the controls drawn over it. A map view fits edge to edge, without it.
 */
export const OCEAN_FIT_MARGIN = 0.08;

/** A box grown on every side by `fraction` of its own width (x) and height (y). */
export function padBox(b: Box, fraction: number): Box {
  const dx = (b.maxX - b.minX) * fraction;
  const dy = (b.maxY - b.minY) * fraction;
  return { minX: b.minX - dx, minY: b.minY - dy, maxX: b.maxX + dx, maxY: b.maxY + dy };
}

/** The box around every top-level map on the ocean, with no margin. */
export function oceanPlacedBox(tree: MapTree): Box | null {
  return boxOf([
    ...tree.roots.flatMap((n) => (n.placement ? placementCorners(n.placement, n.map) : [])),
    ...(tree.ocean?.keepInView ?? []),
  ]);
}

/** The sea one can be at: the ocean's own rectangle, and any map or point kept in view beyond it. */
export function oceanReach(tree: MapTree): Box | null {
  if (!tree.ocean) return null;
  const { width, height } = tree.ocean;
  const placed = oceanPlacedBox(tree);
  return boxOf([
    [0, 0],
    [width, height],
    ...(placed
      ? ([
          [placed.minX, placed.minY],
          [placed.maxX, placed.maxY],
        ] as Point[])
      : []),
  ]);
}

/**
 * What the ocean view fits on open: the placed maps plus `OCEAN_FIT_MARGIN` of
 * sea on every side. `OceanZoomLimit` takes its floor from this same box.
 */
export function oceanFitBox(tree: MapTree): Box | null {
  const placed = oceanPlacedBox(tree);
  return placed && padBox(placed, OCEAN_FIT_MARGIN);
}
