/**
 * The steps for one picture, in order: found out on a small copy of it
 * (`planBlend`), then laid on its own pixels (`applyBlend`). So a picture of
 * 8192 px costs the memory of its pixels, and the steps no more than those of
 * one of `WORK_SIDE`.
 */
import { coastGlow, GLOW_COLOR } from "./coastGlow";
import { edgeAlpha } from "./edgeAlpha";
import { edgeNoise, type Pixels } from "./grid";
import { landMask } from "./landMask";
import type { BlendRecipe } from "./recipe";
import { seaSample, type SeaSample } from "./seaTint";

/** The longest side the steps work at. */
export const WORK_SIDE = 1536;

/** What `applyBlend` lays on a picture. */
export interface BlendCover {
  width: number;
  height: number;
  /** How much of the picture shows, 0 to 1. */
  alpha: Float32Array;
  /** How much light lies under it, 0 to 1. */
  glow: Float32Array;
}

export interface BlendPlan extends BlendCover {
  sea: SeaSample;
}

/** `picture` is at most `WORK_SIDE` long; `seed` comes from the picture's hash. */
export function planBlend(picture: Pixels, recipe: BlendRecipe, seed: number): BlendPlan {
  const { width, height } = picture;
  if (Math.max(width, height) > WORK_SIDE) throw new Error("shrink the picture first");
  const mask = landMask(picture, recipe);
  const noise = edgeNoise(width, height, mask.unit, seed);
  return {
    width,
    height,
    alpha: edgeAlpha(mask, recipe, noise),
    glow: coastGlow(mask, recipe, noise),
    sea: seaSample(picture, mask),
  };
}

/**
 * Blends the picture's own pixels, in place. What the picture itself hides
 * (fog, or clear paper) stays hidden, and a pixel it shows only in part gets no
 * light, so the soft edge of fog doesn't look like a coast. A pixel that shows
 * nothing is zeroed whole: the frame must not come back when a program throws
 * the transparency away.
 */
export function applyBlend(picture: Pixels, plan: BlendCover): void {
  const { data, width, height } = picture;
  const cols = positions(width, plan.width);
  const rows = positions(height, plan.height);
  const w = plan.width;
  const between: Between = { tl: 0, tr: 0, bl: 0, br: 0, fx: 0, fy: 0 };
  for (let y = 0, p = 0; y < height; y++) {
    const top = rows.at[y] * w;
    const bottom = rows.next[y] * w;
    const fy = rows.part[y];
    for (let x = 0; x < width; x++, p += 4) {
      between.tl = top + cols.at[x];
      between.tr = top + cols.next[x];
      between.bl = bottom + cols.at[x];
      between.br = bottom + cols.next[x];
      between.fx = cols.part[x];
      between.fy = fy;
      const own = data[p + 3] / 255;
      const alpha = read(plan.alpha, between) * own;
      const light = own < 1 ? 0 : (1 - alpha) * read(plan.glow, between);
      const both = alpha + light;
      const a = Math.round(both * 255);
      if (a === 0) {
        data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0;
        continue;
      }
      if (light > 0) {
        for (let c = 0; c < 3; c++) {
          data[p + c] = Math.round((data[p + c] * alpha + GLOW_COLOR[c] * light) / both);
        }
      }
      data[p + 3] = a;
    }
  }
}

/** The four numbers a spot lies between, and how far it is to the right and the lower ones. */
interface Between {
  tl: number;
  tr: number;
  bl: number;
  br: number;
  fx: number;
  fy: number;
}

function read(a: Float32Array, { tl, tr, bl, br, fx, fy }: Between): number {
  return (a[tl] * (1 - fx) + a[tr] * fx) * (1 - fy) + (a[bl] * (1 - fx) + a[br] * fx) * fy;
}

/** For each of `size` pixels, the two of `from` it lies between and how far it is to the second. */
function positions(size: number, from: number) {
  const at = new Int32Array(size);
  const next = new Int32Array(size);
  const part = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const p = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / size - 0.5));
    at[i] = Math.floor(p);
    next[i] = Math.min(from - 1, at[i] + 1);
    part[i] = p - at[i];
  }
  return { at, next, part };
}
