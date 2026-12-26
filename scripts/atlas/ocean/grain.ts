/**
 * Engine 2: the grain of the water. It is made from a clean piece of a map's own
 * open sea: the same strength at every size of ripple, but in other places
 * (random phase). So it looks like that map's brushwork, shows no spot of the
 * picture, and repeats without a seam.
 */
import { blur, type Pixels } from "./grid";
import type { Rgb } from "./recipe";

/** The side of the repeating picture, in pixels of the steps' size. */
export const GRAIN_SIDE = 512;
/** How much of the painted grain shows. */
const STRENGTH = 1.1;
/** Its spread in levels of colour, held between these. */
const LEAST = 1.2;
const MOST = 11;
/** What a sea without a clean piece gets. */
const PLAIN = 5;

/** A square piece of open sea, its slow changes taken out, in sixteenths of a level. */
export interface Patch {
  side: number;
  data: Int16Array;
}

const SIDES = [256, 192, 128, 96, 64];

/** The largest square with nothing but clean sea, and of those the one farthest from land. */
export function cleanPatch(
  picture: Pixels,
  clean: (i: number) => boolean,
  toLand: Float32Array,
): Patch | null {
  const { data, width, height } = picture;
  const w = width + 1;
  const bad = new Int32Array(w * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      if (!clean(y * width + x)) row++;
      bad[(y + 1) * w + x + 1] = bad[y * w + x + 1] + row;
    }
  }
  for (const side of SIDES) {
    let best = -1;
    let at = 0;
    for (let y = 0; y + side <= height; y += side >> 2) {
      for (let x = 0; x + side <= width; x += side >> 2) {
        const low = (y + side) * w + x;
        const high = y * w + x;
        if (bad[low + side] - bad[low] - bad[high + side] + bad[high] > 0) continue;
        const far = toLand[(y + (side >> 1)) * width + x + (side >> 1)];
        if (far <= best) continue;
        best = far;
        at = y * width + x;
      }
    }
    if (best < 0) continue;
    const light = new Float32Array(side * side);
    for (let i = 0; i < light.length; i++) {
      const p = (at + Math.floor(i / side) * width + (i % side)) * 4;
      light[i] = (data[p] + data[p + 1] + data[p + 2]) / 3;
    }
    const slow = blur(light, side, side, 5);
    return { side, data: Int16Array.from(light, (v, i) => Math.round((v - slow[i]) * 16)) };
  }
  return null;
}

/** The repeating grain, round 0, in levels of colour. `amount`: 1 is the usual. */
export function grainTile(patch: Patch | null, amount: number): Float32Array {
  const S = GRAIN_SIDE;
  let seed = 12345;
  const chance = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const re = new Float64Array(S * S);
  const im = new Float64Array(S * S);
  let spread = PLAIN;
  if (patch) {
    const { side, data } = patch;
    const fold = (i: number) => Math.sin((Math.PI * (i + 0.5)) / side);
    let squares = 0;
    for (let y = 0, i = 0; y < side; y++)
      for (let x = 0; x < side; x++, i++) {
        re[y * S + x] = (data[i] / 16) * fold(x) * fold(y);
        squares += (data[i] / 16) ** 2;
      }
    spread = Math.sqrt(squares / data.length);
  } else {
    // Plain ripples: chance, with what is wider than a few pixels taken out.
    const a = Float32Array.from({ length: S * S }, chance);
    const soft = blur(a, S, S, 1);
    const slow = blur(a, S, S, 5);
    for (let i = 0; i < a.length; i++) re[i] = soft[i] - slow[i];
  }
  transform(re, im, false);
  const nr = Float64Array.from({ length: S * S }, chance);
  const ni = new Float64Array(S * S);
  transform(nr, ni, false);
  for (let i = 0; i < re.length; i++) {
    const strength = Math.hypot(re[i], im[i]) / (Math.hypot(nr[i], ni[i]) || 1);
    re[i] = strength * nr[i];
    im[i] = strength * ni[i];
  }
  re[0] = im[0] = 0;
  transform(re, im, true);
  let squares = 0;
  for (const v of re) squares += v * v;
  const now = Math.sqrt(squares / re.length);
  const want = Math.min(MOST, Math.max(LEAST, spread)) * STRENGTH * amount;
  const gain = now > 0 ? want / now : 0;
  return Float32Array.from(re, (v) => v * gain);
}

/** The grain between its pixels, going round at its edges. */
export function grainAt(tile: Float32Array, x: number, y: number): number {
  const S = GRAIN_SIDE;
  const left = Math.floor(x);
  const top = Math.floor(y);
  const fx = x - left;
  const fy = y - top;
  const x0 = left & (S - 1);
  const x1 = (left + 1) & (S - 1);
  const y0 = (top & (S - 1)) * S;
  const y1 = ((top + 1) & (S - 1)) * S;
  return (
    (tile[y0 + x0] * (1 - fx) + tile[y0 + x1] * fx) * (1 - fy) +
    (tile[y1 + x0] * (1 - fx) + tile[y1 + x1] * fx) * fy
  );
}

/** The grain as a picture to lay over water of about this colour: thin white, and thin black. */
export function grainPicture(tile: Float32Array, over: Rgb): Pixels {
  const level = Math.max(16, (over[0] + over[1] + over[2]) / 3);
  const data = new Uint8Array(tile.length * 4);
  for (let i = 0; i < tile.length; i++) {
    const v = tile[i];
    const a = Math.min(255, Math.round((255 * Math.abs(v)) / (v > 0 ? 255 - level : level)));
    if (a === 0) continue;
    if (v > 0) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
    data[i * 4 + 3] = a;
  }
  return { data, width: GRAIN_SIDE, height: GRAIN_SIDE };
}

/** The Fourier transform of a square of `GRAIN_SIDE`, in place; back without its scale. */
function transform(re: Float64Array, im: Float64Array, back: boolean): void {
  const S = GRAIN_SIDE;
  for (let r = 0; r < S; r++)
    line(re.subarray(r * S, r * S + S), im.subarray(r * S, r * S + S), back);
  const a = new Float64Array(S);
  const b = new Float64Array(S);
  for (let x = 0; x < S; x++) {
    for (let y = 0; y < S; y++) {
      a[y] = re[y * S + x];
      b[y] = im[y * S + x];
    }
    line(a, b, back);
    for (let y = 0; y < S; y++) {
      re[y * S + x] = a[y];
      im[y * S + x] = b[y];
    }
  }
}

function line(re: Float64Array, im: Float64Array, back: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let length = 2; length <= n; length <<= 1) {
    const half = length / 2;
    const angle = ((back ? 2 : -2) * Math.PI) / length;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(angle * k);
      const s = Math.sin(angle * k);
      for (let i = k; i < n; i += length) {
        const r = re[i + half] * c - im[i + half] * s;
        const t = re[i + half] * s + im[i + half] * c;
        re[i + half] = re[i] - r;
        im[i + half] = im[i] - t;
        re[i] += r;
        im[i] += t;
      }
    }
  }
}
