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
  const { wide, fine } = edgeNoise(width, height, longest / 1000, seed);
  // The frame is cut off where the picture fades only: on a seam it would leave a gap.
  const shapes = leftOut(width, height, { trim: 0, leaveOut: recipe.leaveOut });
  const toShape = distanceTo(shapes, width, height);

  /** 0 at an edge and before it, 1 a strip further in. */
  const inFrom = (d: number, i: number) => {
    const t = Math.min(1, Math.max(0, d / strip));
    // The bays are widest in the middle of the strip and none at its ends, so 0 stays 0.
    const sway = recipe.coast * (0.45 * wide[i] + 0.15 * fine[i]) * 4 * t * (1 - t);
    return smooth(0, 1, t + sway);
  };
  const alpha = new Float32Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      // Each side for itself, so that a corner comes out round.
      let a = inFrom(toShape[i], i);
      if (sides.left) a *= inFrom(x - cut, i);
      if (sides.right) a *= inFrom(width - 1 - x - cut, i);
      if (sides.top) a *= inFrom(y - cut, i);
      if (sides.bottom) a *= inFrom(height - 1 - y - cut, i);
      alpha[i] = a;
    }
  }
  return { width, height, alpha, glow: new Float32Array(alpha.length) };
}
