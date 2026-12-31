/**
 * How much of a picture shows when its edge fades into the map round it (ADR-0009,
 * "Into the land"): 1 in the middle, and down to 0 over a strip along the sides that
 * fade and round each shape left out. The strip is uneven, so no straight line shows.
 *
 * What fades is a piece of ground (`fadingGround`), and every picture on it takes its
 * part of one strip with one unevenness, measured in the map's own pixels. So two
 * pictures side by side meet without a step, whatever size their files have.
 *
 * PLAYER SAFETY. Nothing here looks at the picture: only at its size and its place on
 * the map. `applyBlend` multiplies by the picture's own transparency.
 */
import type { MapDocument, MapLayer, SoftEdge } from "../../../src/atlas/content/schema";
import type { BlendCover } from "./blendPicture";
import { distanceTo, edgeNoise, smooth } from "./grid";
import { leftOut } from "./landMask";
import type { LandRecipe } from "./recipe";

/** The noise's own measure as a part of the strip: its bays are about nine times as wide. */
const BAY = 0.03;
/** The strip is at most this much of what the shorter side has left, so the middle is always whole. */
const MOST = 0.4;
/** How long the noise is worked out at, whatever the size of the files. */
const NOISE_SIDE = 1024;

export interface Sides {
  left: boolean;
  top: boolean;
  right: boolean;
  bottom: boolean;
}

/** What fades as one, and where a picture lies on it, in the map's pixels. */
export interface Ground {
  width: number;
  height: number;
  at: { x: number; y: number; width: number; height: number };
  sides: Sides;
  /** East and west meet. */
  wraps: boolean;
}

export type FadingMap = Pick<MapDocument, "width" | "height" | "wrapX"> & {
  layers: readonly Pick<MapLayer, "x" | "y" | "width" | "height" | "rotation">[];
};

/**
 * One picture alone fades on all its sides. Several fade as one, along the map's own border, or
 * a seam would show between two; one of them that lies turned doesn't. Where east and west
 * meet there is no edge.
 */
export function fadingGround(map: FadingMap, layer: FadingMap["layers"][number]): Ground {
  // Half a pixel off is still on the border.
  const onto = (v: number, edge: number) => (Math.abs(v - edge) < 0.5 ? edge : v);
  const [x, y] = [onto(layer.x, 0), onto(layer.y, 0)];
  const width = onto(layer.x + layer.width, map.width) - x;
  const height = onto(layer.y + layer.height, map.height) - y;
  if (map.layers.length < 2) {
    const wraps = !!map.wrapX && !layer.rotation && x <= 0 && x + width >= map.width;
    const sides = { left: !wraps, top: true, right: !wraps, bottom: true };
    return { width, height, at: { x: 0, y: 0, width, height }, sides, wraps };
  }
  const wraps = !!map.wrapX;
  const fades = !layer.rotation;
  const sides = { left: fades && !wraps, top: fades, right: fades && !wraps, bottom: fades };
  return { width: map.width, height: map.height, at: { x, y, width, height }, sides, wraps };
}

/** The unevenness of a whole ground, asked for by the spot on it. */
function groundNoise({ width, height, wraps }: Ground, strip: number, seed: number) {
  const by = NOISE_SIDE / Math.max(width, height);
  const [w, h] = [width, height].map((v) => Math.max(1, Math.round(v * by)));
  // Where east meets west the noise goes on past the end, and over into its own beginning.
  const over = wraps ? Math.max(1, Math.round(w / 8)) : 0;
  const { wide, fine } = edgeNoise(w + over, h, strip * by * BAY, seed);
  if (over > 0) {
    for (const a of [wide, fine])
      for (let y = 0; y < h; y++)
        for (let x = 0; x < over; x++) {
          const i = y * (w + over) + x;
          a[i] = a[i + w] + ((a[i] - a[i + w]) * x) / over;
        }
  }
  const row = w + over;
  return (x: number, y: number): [wide: number, fine: number] => {
    const fx = Math.min(row - 1, Math.max(0, (x / width) * w));
    const fy = Math.min(h - 1, Math.max(0, (y / height) * h));
    const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
    const [x1, y1] = [Math.min(row - 1, x0 + 1), Math.min(h - 1, y0 + 1)];
    const [px, py] = [fx - x0, fy - y0];
    const read = (a: Float32Array) =>
      (a[y0 * row + x0] * (1 - px) + a[y0 * row + x1] * px) * (1 - py) +
      (a[y1 * row + x0] * (1 - px) + a[y1 * row + x1] * px) * py;
    return [read(wide), read(fine)];
  };
}

/** In the map's pixels: how wide a border is cut off, and the strip after it that fades. */
function measures(recipe: LandRecipe, { width, height, sides }: Ground) {
  const longest = Math.max(width, height);
  const cut = recipe.trim * longest;
  /** What is left of a side once its border is cut off. */
  const rest = (size: number, first: boolean, last: boolean) =>
    size - (first ? cut : 0) - (last ? cut : 0);
  const across = rest(width, sides.left, sides.right);
  const down = rest(height, sides.top, sides.bottom);
  return { cut, fades: Math.min(recipe.fade * longest, MOST * Math.min(across, down)) };
}

/**
 * About the same edge for a browser to lay over the picture itself: straight, and without the
 * shapes left out. For the DM's own views, where the faded picture isn't there, or not yet.
 * Nothing for a picture that shares its ground with others, or that goes round the world.
 */
export function softEdge(
  map: FadingMap,
  layer: FadingMap["layers"][number],
  recipe: LandRecipe,
): SoftEdge | undefined {
  const ground = fadingGround(map, layer);
  if (map.layers.length > 1 || ground.wraps) return undefined;
  const { cut, fades } = measures(recipe, ground);
  const along = (size: number): [number, number] => [cut / size, (cut + fades) / size];
  return { x: along(ground.width), y: along(ground.height) };
}

/**
 * `width` and `height` are those of the picture shrunk to at most `WORK_SIDE`; `seed` is the
 * map's, the same for all its pictures. Throws when nothing of the picture would show.
 */
export function landEdge(
  width: number,
  height: number,
  recipe: LandRecipe,
  ground: Ground,
  seed: number,
): BlendCover {
  const { at, sides } = ground;
  const { cut, fades } = measures(recipe, ground);
  // A picture's pixel, in the map's.
  const pixel = Math.sqrt((at.width * at.height) / (width * height));
  const strip = Math.max(pixel, fades);
  const noiseAt = groundNoise(ground, strip, seed);
  // The frame is cut off where the picture fades only: on a seam it would leave a gap.
  const shapes = leftOut(width, height, { trim: 0, leaveOut: recipe.leaveOut });
  const toShape = distanceTo(shapes, width, height);

  /** From how much of the strip lies between an edge and the spot: 0 at the edge and before it. */
  const shown = (t: number, x: number, y: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const [wide, fine] = noiseAt(x, y);
    // The bays are widest in the middle of the strip and none at its ends, so 0 stays 0.
    const sway = recipe.coast * (0.45 * wide + 0.15 * fine) * 4 * t * (1 - t);
    return smooth(0, 1, t + sway);
  };
  /** How far a spot is still from the end of the strip, as a part of it. */
  const left = (v: number, size: number, first: boolean, last: boolean) =>
    Math.max(first ? 1 - (v - cut) / strip : 0, last ? 1 - (size - v - cut) / strip : 0, 0);
  const alpha = new Float32Array(width * height);
  let most = 0;
  for (let j = 0, i = 0; j < height; j++) {
    // The outermost pixels lie on the edge itself, where nothing shows.
    const y = at.y + (at.height * j) / Math.max(1, height - 1);
    const up = left(y, ground.height, sides.top, sides.bottom);
    for (let k = 0; k < width; k++, i++) {
      const x = at.x + (at.width * k) / Math.max(1, width - 1);
      const side = left(x, ground.width, sides.left, sides.right);
      // By the two together, so that a corner comes out round.
      alpha[i] = shown(1 - Math.hypot(side, up), x, y);
      if (alpha[i] > 0) alpha[i] *= shown((toShape[i] * pixel) / strip, x, y);
      most = Math.max(most, alpha[i]);
    }
  }
  if (most < 0.5 / 255) {
    throw new Error("nothing of it is left. Cut off less of its border, or leave less out");
  }
  return { width, height, alpha, glow: new Float32Array(alpha.length) };
}
