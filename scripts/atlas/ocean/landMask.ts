/**
 * Step 1: which pixels are land, sea, left out (the frame and the shapes the
 * DM drew) or not seen (under fog, or clear in the picture itself).
 *
 * Land is what isn't blue enough, in pieces that are large enough: the names
 * and small signs in the open sea are not land. They aren't sea either
 * (`notSea`), or their ink would stain the sea's colour (`seaTint`).
 *
 * A pixel that isn't seen whole says nothing about land or sea here and lends no colour to the
 * pixels beside it, so no line of the result tells what is under fog.
 */
import type { Point } from "../../../src/atlas/content/schema";
import { blur, distanceTo, type Pixels } from "./grid";
import type { BlendRecipe } from "./recipe";

export const SEA = 0;
export const LAND = 1;
export const LEFT_OUT = 2;
export const UNSEEN = 3;

export interface Mask {
  width: number;
  height: number;
  /** A thousandth of the longest side: every width in the engine is counted in it. */
  unit: number;
  /** SEA, LAND, LEFT_OUT or UNSEEN for each pixel. */
  kind: Uint8Array;
  /** 1 for all that isn't blue, small signs and letters too. */
  notSea: Uint8Array;
  /** How far inside what stays each pixel is: its distance from what is left out. */
  inside: Float32Array;
}

export function landMask(picture: Pixels, recipe: BlendRecipe): Mask {
  const { data, width, height } = picture;
  const n = width * height;
  const unit = Math.max(width, height) / 1000;
  const out = leftOut(width, height, recipe);
  const kind = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    kind[i] = out[i] ? LEFT_OUT : data[i * 4 + 3] === 255 ? SEA : UNSEEN;
  }
  const inside = distanceTo(out, width, height);

  const blue = blueness(picture, Math.max(1, 2.2 * unit));
  const notSea = new Uint8Array(n);
  for (let i = 0; i < n; i++) notSea[i] = kind[i] === SEA && blue[i] < recipe.land ? 1 : 0;

  // A piece that touches what is left out is often a rest of the frame: it must be larger.
  const area = unit * unit;
  eachPiece(notSea, width, height, (piece) => {
    if (piece.length <= 160 * area) return;
    if (piece.length < 500 * area && piece.some((i) => inside[i] < 2)) return;
    for (const i of piece) kind[i] = LAND;
  });
  return { width, height, unit, kind, notSea, inside };
}

/** How much bluer than red the picture is round each pixel, from the pixels that are seen only. */
function blueness({ data, width, height }: Pixels, sigma: number): Float32Array {
  const n = width * height;
  const diff = new Float32Array(n);
  const seen = new Float32Array(n);
  let all = true;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] !== 255) {
      all = false;
      continue;
    }
    diff[i] = data[i * 4 + 2] - data[i * 4];
    seen[i] = 1;
  }
  const soft = blur(diff, width, height, sigma);
  if (all) return soft;
  const weight = blur(seen, width, height, sigma);
  for (let i = 0; i < n; i++) soft[i] = weight[i] > 1e-4 ? soft[i] / weight[i] : 0;
  return soft;
}

/** 1 in the frame, which is as wide on every side, and in each shape the DM left out. */
function leftOut(width: number, height: number, { trim, leaveOut }: BlendRecipe): Uint8Array {
  const out = new Uint8Array(width * height);
  const frame = trim * Math.max(width, height);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.min(y + 0.5, height - y - 0.5) < frame;
    for (let x = 0; x < width; x++, i++) {
      if (row || Math.min(x + 0.5, width - x - 0.5) < frame) out[i] = 1;
    }
  }
  for (const shape of leaveOut) fillShape(out, width, height, shape);
  return out;
}

/** Marks the pixels whose middle is in the shape (even-odd). Its points are fractions of the picture. */
function fillShape(out: Uint8Array, width: number, height: number, shape: Point[]): void {
  for (let y = 0; y < height; y++) {
    const at = (y + 0.5) / height;
    const cuts: number[] = [];
    for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
      const [xi, yi] = shape[i];
      const [xj, yj] = shape[j];
      if (yi > at !== yj > at) cuts.push(((xj - xi) * (at - yi)) / (yj - yi) + xi);
    }
    cuts.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      const from = Math.max(0, Math.ceil(cuts[c] * width - 0.5));
      const to = Math.min(width - 1, Math.floor(cuts[c + 1] * width - 0.5));
      for (let x = from; x <= to; x++) out[y * width + x] = 1;
    }
  }
}

/** Calls `visit` with the pixels of each connected piece of `marked`. The list is reused: don't keep it. */
export function eachPiece(
  marked: Uint8Array,
  width: number,
  height: number,
  visit: (piece: Int32Array) => void,
): void {
  const n = width * height;
  const done = new Uint8Array(n);
  const queue = new Int32Array(n);
  let size = 0;
  const add = (i: number) => {
    if (!marked[i] || done[i]) return;
    done[i] = 1;
    queue[size++] = i;
  };
  for (let start = 0; start < n; start++) {
    if (!marked[start] || done[start]) continue;
    size = 0;
    add(start);
    for (let q = 0; q < size; q++) {
      const i = queue[q];
      const x = i % width;
      if (x > 0) add(i - 1);
      if (x < width - 1) add(i + 1);
      if (i >= width) add(i - width);
      if (i < n - width) add(i + width);
    }
    visit(queue.subarray(0, size));
  }
}
