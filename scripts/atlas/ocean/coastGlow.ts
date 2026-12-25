/**
 * Step 3: the light in the water along the coast, 0 to 1. It is laid under the
 * picture, so it shows only where the picture fades or was cut: there the land
 * would otherwise stand on the bare sea, without the pale water painted maps
 * have round their coasts.
 */
import { distanceTo, smooth, type EdgeNoise } from "./grid";
import { coastLine } from "./edgeAlpha";
import { LAND, type Mask } from "./landMask";
import type { BlendRecipe, Rgb } from "./recipe";

/** The colour of that light. */
export const GLOW_COLOR: Rgb = [74, 122, 134];

export function coastGlow(mask: Mask, recipe: BlendRecipe, noise: EdgeNoise): Float32Array {
  const { width, height, unit, kind } = mask;
  const glow = new Float32Array(width * height);
  if (recipe.glow === 0) return glow;
  const cut = coastLine(mask, recipe, noise);
  const shown = new Uint8Array(glow.length);
  for (let i = 0; i < shown.length; i++) shown[i] = kind[i] === LAND && cut[i] > 0 ? 1 : 0;
  const toCoast = distanceTo(shown, width, height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      // Nothing at the picture's own edge, or the light would end in a line.
      const edge = Math.min(x, width - 1 - x, y, height - 1 - y);
      glow[i] =
        recipe.glow * 0.62 * Math.exp(-toCoast[i] / (11 * unit)) * smooth(0, 10 * unit, edge);
    }
  }
  return glow;
}
