/**
 * Step 2: how much of the picture shows at each pixel, 0 to 1. The picture's
 * own sea stays and fades only near what is left out. Land doesn't fade: it
 * ends there in a rough coast.
 *
 * A pixel that isn't seen whole gets a number too, from the seen land near it:
 * `applyBlend` multiplies by the picture's own transparency, which is what
 * keeps fog clear and a soft edge soft.
 */
import { distanceTo, smooth, type EdgeNoise } from "./grid";
import { LAND, LEFT_OUT, type Mask } from "./landMask";
import type { BlendRecipe } from "./recipe";

export function edgeAlpha(mask: Mask, recipe: BlendRecipe, noise: EdgeNoise): Float32Array {
  const { width, height, unit, kind, inside } = mask;
  const n = width * height;
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) land[i] = kind[i] === LAND ? 1 : 0;
  const toLand = distanceTo(land, width, height);
  const cut = coastLine(mask, recipe, noise);

  const start = 3 * unit;
  const end = Math.max(start + 1, recipe.fade * 1000 * unit);
  // On a wide fade the bays are small beside it; on a narrow one they would show the frame.
  const sway = Math.min(6 * unit, (end - start) / 4);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === LEFT_OUT) continue;
    const sea = smooth(start, end, inside[i] + noise.wide[i] * sway);
    const coast = smooth(-1.5 * unit, 1.5 * unit, cut[i]);
    const byLand = 1 - smooth(2 * unit, 16 * unit, toLand[i]);
    alpha[i] = sea * (1 - byLand) + coast * byLand;
  }
  return alpha;
}

/**
 * Where land ends when it runs up to the frame: above 0 it stays, below 0 it
 * is cut off. The rougher the coast, the further inside it lies, so that its
 * bays never reach the frame.
 */
export function coastLine(mask: Mask, recipe: BlendRecipe, noise: EdgeNoise): Float32Array {
  const rough = recipe.coast * 2 * mask.unit;
  const cut = new Float32Array(mask.inside.length);
  for (let i = 0; i < cut.length; i++) {
    cut[i] = mask.inside[i] - rough * (13 + 8 * noise.wide[i] + 3 * noise.fine[i]);
  }
  return cut;
}
