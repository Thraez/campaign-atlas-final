/**
 * Engine 2, one canvas: the picture of its sea, from the coasts of all pictures
 * on it down to one deep colour. It is smooth, so it may be small; the grain
 * lies over it as a picture of its own that repeats.
 *
 * Its size and place come from the coasts that show and from the canvas, never
 * from a picture's frame, so it says nothing of a picture that shows none.
 */
import { edgeNoise, smooth, type Pixels } from "./grid";
import {
  backwards,
  reachOf,
  stepsAt,
  toCanvas,
  unitOf,
  type Box,
  type PlacedShore,
} from "./placed";
import type { Rgb } from "./recipe";
import type { Tint } from "./seaTint";
import { BAND, DEEP_AT, outward, SOFT, sayOf, waterTo, type Water } from "./water";

/** The longest side of a sea, in pixels. */
export const SEA_SIDE = 2560;
/** How far past the maps' water it may go on, in parts of its longest side. */
const MORE = 0.3;
/** Its pixels are no finer than this many thousandths of the smallest picture. */
const FINEST = 2;

export interface SeaShore extends PlacedShore {
  /** The water of its own sea. */
  water: Water;
}

export interface SoftSea extends Pixels {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * `deep`: the canvas's sea far from every coast. `under`: the sea that engine 1
 * makes for the pictures on this canvas that name it. `canvas`: its size, so that
 * the slow swells go on over the open sea and not only near the maps.
 */
export function softSea(
  placed: SeaShore[],
  deep: Rgb,
  under: Tint["picture"] = null,
  canvas?: { width: number; height: number },
): SoftSea | null {
  const shores = placed.flatMap((p) => {
    const reach = reachOf(p);
    return reach ? [{ ...p, reach, unit: unitOf(toCanvas(p)), back: backwards(toCanvas(p)) }] : [];
  });
  if (shores.length === 0) return null;
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const under4 = under && {
    x0: under.x,
    y0: under.y,
    x1: under.x + under.w,
    y1: under.y + under.h,
  };
  for (const b of [...shores.map((s) => s.reach), ...(under4 ? [under4] : [])]) {
    box.x0 = Math.min(box.x0, b.x0);
    box.y0 = Math.min(box.y0, b.y0);
    box.x1 = Math.max(box.x1, b.x1);
    box.y1 = Math.max(box.y1, b.y1);
  }
  if (canvas) {
    // Not further than this: a small map on a wide ocean keeps its fine colours.
    const more = MORE * Math.max(box.x1 - box.x0, box.y1 - box.y0);
    box.x0 = Math.min(box.x0, Math.max(0, box.x0 - more));
    box.y0 = Math.min(box.y0, Math.max(0, box.y0 - more));
    box.x1 = Math.max(box.x1, Math.min(canvas.width, box.x1 + more));
    box.y1 = Math.max(box.y1, Math.min(canvas.height, box.y1 + more));
  }
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const cell = Math.max(Math.max(w, h) / SEA_SIDE, FINEST * Math.min(...shores.map((s) => s.unit)));
  const width = Math.max(1, Math.round(w / cell));
  const height = Math.max(1, Math.round(h / cell));
  const dx = w / width;
  const dy = h / height;

  /** Calls `visit` with each cell a coast reaches and its distance there. */
  const each = (s: (typeof shores)[number], visit: (i: number, steps: number) => void) => {
    const first = (v: number, size: number) => Math.max(0, Math.floor(v / size));
    const c1 = Math.min(width, Math.ceil((s.reach.x1 - box.x0) / dx));
    const r1 = Math.min(height, Math.ceil((s.reach.y1 - box.y0) / dy));
    const m = s.back;
    for (let r = first(s.reach.y0 - box.y0, dy); r < r1; r++) {
      const y = box.y0 + (r + 0.5) * dy;
      for (let c = first(s.reach.x0 - box.x0, dx); c < c1; c++) {
        const x = box.x0 + (c + 0.5) * dx;
        const at = stepsAt(s.shore, m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
        if (at !== null && Math.abs(at) < DEEP_AT) visit(r * width + c, Math.abs(at));
      }
    }
  };
  const near = new Float32Array(width * height);
  const says = new Float32Array(width * height);
  for (const s of shores)
    each(s, (i, steps) => {
      near[i] += Math.exp(-steps / SOFT);
      says[i] += sayOf(steps);
    });
  const sums = [0, 1, 2].map(() => new Float32Array(width * height));
  const stepsOf = (e: number) => (e > 0 ? Math.max(0, -SOFT * Math.log(e)) : DEEP_AT);
  for (const s of shores) {
    // Its own scale; far from the coast the canvas's deep comes in for its own.
    const colour = waterTo(s.water, s.shore.light, deep);
    each(s, (i, steps) => {
      const share = sayOf(steps) / says[i];
      const at = stepsOf(near[i]);
      for (let c = 0; c < 3; c++) sums[c][i] += share * colour(c, at);
    });
  }

  // Fainter on a bright sea, where the same share of the light is more to see.
  const faint = 1 - 0.6 * smooth(60, 190, (deep[0] + deep[1] + deep[2]) / 3);
  const swell = swells(shores, w, h);
  const data = new Uint8Array(width * height * 4);
  for (let r = 0, i = 0; r < height; r++) {
    for (let c = 0; c < width; c++, i++) {
      const at = stepsOf(near[i]);
      const out = near[i] > 0 ? outward(at) : 1;
      // Nothing at the edge: there the canvas's plain colour goes on.
      const edge =
        Math.min(c + 0.5, width - c - 0.5, r + 0.5, height - r - 0.5) / Math.max(width, height);
      const move =
        1 +
        faint *
          smooth(BAND, 100, at) *
          smooth(0, 0.06, edge) *
          swell((c + 0.5) * dx, (r + 0.5) * dy);
      for (let k = 0; k < 3; k++) {
        const far = under
          ? underAt(under, box.x0 + (c + 0.5) * dx, box.y0 + (r + 0.5) * dy, k, deep)
          : deep[k];
        // Round the maps the deep is in the sums already; only what lies under it is still to come.
        const v = (near[i] > 0 ? sums[k][i] + (far - deep[k]) * out : far) * move;
        data[i * 4 + k] = Math.min(255, Math.max(0, Math.round(v)));
      }
      data[i * 4 + 3] = 255;
    }
  }
  return { data, width, height, x: box.x0, y: box.y0, w, h };
}

/** The colour engine 1's sea has at a spot of the canvas. */
function underAt(under: NonNullable<Tint["picture"]>, x: number, y: number, k: number, deep: Rgb) {
  const c = ((x - under.x) / under.w) * under.width - 0.5;
  const r = ((y - under.y) / under.h) * under.height - 0.5;
  if (c < 0 || r < 0 || c >= under.width - 1 || r >= under.height - 1) return deep[k];
  const c0 = Math.floor(c);
  const r0 = Math.floor(r);
  let v = 0;
  for (const [col, row, part] of [
    [c0, r0, (1 - c + c0) * (1 - r + r0)],
    [c0 + 1, r0, (c - c0) * (1 - r + r0)],
    [c0, r0 + 1, (1 - c + c0) * (r - r0)],
    [c0 + 1, r0 + 1, (c - c0) * (r - r0)],
  ]) {
    const i = (row * under.width + col) * 4;
    const a = under.data[i + 3] / 255;
    v += part * (under.data[i + k] * a + deep[k] * (1 - a));
  }
  return v;
}

/** Slow, faint changes of light, so that the open sea isn't one flat colour. */
function swells(shores: { unit: number }[], w: number, h: number) {
  const unit = shores.reduce((sum, s) => sum + s.unit, 0) / shores.length;
  const cell = Math.max(12 * unit, Math.max(w, h) / 640);
  const cols = Math.ceil(w / cell) + 2;
  const rows = Math.ceil(h / cell) + 2;
  // `edgeNoise` counts in ninths: bumps of about 250 and 70 thousandths of a picture.
  const { wide, fine } = edgeNoise(cols, rows, (28 * unit) / cell, 1);
  return (x: number, y: number) => {
    const c = x / cell;
    const r = y / cell;
    const c0 = Math.floor(c);
    const r0 = Math.floor(r);
    const fc = c - c0;
    const fr = r - r0;
    const i = r0 * cols + c0;
    return 0.05 * between4(wide, i, cols, fc, fr) + 0.035 * between4(fine, i, cols, fc, fr);
  };
}

/** Out here and not in `swells`: a new function for each of a million pixels takes its time. */
const between4 = (a: Float32Array, i: number, cols: number, fc: number, fr: number) =>
  (a[i] * (1 - fc) + a[i + 1] * fc) * (1 - fr) +
  (a[i + cols] * (1 - fc) + a[i + cols + 1] * fc) * fr;
