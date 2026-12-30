/**
 * How much of a picture shows when its edge fades into the map round it (ADR-0009,
 * "Into the land"): 1 in the middle, and down to 0 over a strip along the sides that
 * fade and round each shape left out. The strip is uneven, so no straight line shows.
 *
 * PLAYER SAFETY. Nothing here looks at the picture: only its size, and the number its
 * shipped bytes give. `applyBlend` multiplies by the picture's own transparency.
 */
import type { MapDocument, MapLayer } from "../../../src/atlas/content/schema";
import type { BlendCover } from "./blendPicture";
import { distanceTo, edgeNoise, smooth } from "./grid";
import { leftOut } from "./landMask";
import type { LandRecipe } from "./recipe";

/** The noise's own measure as a part of the strip: its bays are about nine times as wide. */
const BAY = 0.03;

export interface Sides {
  left: boolean;
  top: boolean;
  right: boolean;
  bottom: boolean;
}

/**
 * The sides of a picture that fade. One picture alone: all four. Of several only those on the
 * map's own border, or a seam would show between two; none of one that lies turned.
 */
export function fadingSides(
  map: Pick<MapDocument, "width" | "height" | "layers">,
  layer: MapLayer,
): Sides {
  if (map.layers.length < 2) return { left: true, top: true, right: true, bottom: true };
  const straight = !layer.rotation;
  // Half a pixel off is still on the border.
  return {
    left: straight && layer.x < 0.5,
    top: straight && layer.y < 0.5,
    right: straight && layer.x + layer.width > map.width - 0.5,
    bottom: straight && layer.y + layer.height > map.height - 0.5,
  };
}

/** `width` and `height` are those of the picture shrunk to at most `WORK_SIDE`; `seed` comes from its hash. */
export function landEdge(
  width: number,
  height: number,
  recipe: LandRecipe,
  sides: Sides,
  seed: number,
): BlendCover {
  const longest = Math.max(width, height);
  const strip = Math.max(1, recipe.fade * longest);
  const cut = recipe.trim * longest;
  const { wide, fine } = edgeNoise(width, height, strip * BAY, seed);
  // The frame is cut off where the picture fades only: on a seam it would leave a gap.
  const shapes = leftOut(width, height, { trim: 0, leaveOut: recipe.leaveOut });
  const toShape = distanceTo(shapes, width, height);

  /** From how much of the strip lies between an edge and the pixel: 0 at the edge and before it. */
  const shown = (part: number, i: number) => {
    const t = Math.min(1, Math.max(0, part));
    // The bays are widest in the middle of the strip and none at its ends, so 0 stays 0.
    const sway = recipe.coast * (0.45 * wide[i] + 0.15 * fine[i]) * 4 * t * (1 - t);
    return smooth(0, 1, t + sway);
  };
  const alpha = new Float32Array(width * height);
  /** How far a pixel is still from the end of the strip, as a part of it. */
  const left = (at: number, size: number, first: boolean, last: boolean) =>
    Math.max(first ? 1 - (at - cut) / strip : 0, last ? 1 - (size - 1 - at - cut) / strip : 0, 0);
  for (let y = 0, i = 0; y < height; y++) {
    const down = left(y, height, sides.top, sides.bottom);
    for (let x = 0; x < width; x++, i++) {
      const across = left(x, width, sides.left, sides.right);
      // By the two together, so that a corner comes out round.
      alpha[i] = shown(1 - Math.hypot(across, down), i) * shown(toShape[i] / strip, i);
    }
  }
  return { width, height, alpha, glow: new Float32Array(alpha.length) };
}
