/**
 * Where a map's shapes go: the canvas (`SceneShapes`) says it, `MapShapes` draws by it.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { MapDocument } from "../content/schema";
import { IDENTITY, type Matrix } from "../canvas/matrix";

/** Where a map's pixels go. Keep it the same object while nothing in it changes. */
export interface MapPlace {
  /** The map's pixels to those of the view. */
  place: Matrix;
  /** How tall the view is, in its pixels. */
  viewHeight: number;
  /** How many px of the ground (the ocean) a px of the map is: areas of all maps compare by it. */
  ground: number;
  /** A copy beside a map that wraps lies this many map px over. */
  dx: number;
}

/** A map at its own pixels. */
export const ownPlace = (map: MapDocument, dx = 0): MapPlace => ({
  place: IDENTITY,
  viewHeight: map.height,
  ground: 1,
  dx,
});

/** On every shape's path: its map, and whether it belongs to a copy beside it. */
export const SHAPE_ATTRIBUTE = "data-shape-of";
export const COPY_ATTRIBUTE = "data-shape-copy";
