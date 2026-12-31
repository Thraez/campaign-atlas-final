/**
 * Engine 2: the ripples of the water, one small picture that repeats. It is made
 * from numbers alone, not from a map's sea: a painter's brushwork holds the
 * pixels of its picture, and they show as blocks when one zooms in.
 *
 * The page lays it over the sea at about one size on screen, whatever the zoom
 * (`src/atlas/canvas/seaGrain.ts`): the next finer one fades in as this one
 * grows. For that the ripples are alike at every size, and none is finer than a
 * few pixels.
 */
import type { Pixels } from "./grid";
import type { Rgb } from "./recipe";

/** The side of the repeating picture, in pixels. */
export const GRAIN_SIDE = 512;
/** Its usual spread, in levels of colour. */
const SPREAD = 1.7;
/** The shortest and the longest ripple, in pixels. The longest is far shorter than the side: a large shape would show that it repeats. */
const SHORTEST = 9;
const LONGEST = 100;
/** Water lies in long low lines: a ripple across the screen is this much stronger than one up and down it. */
const LYING = 1.9;
/** How far they lean, in radians. */
const LEAN = 0.16;

/** The repeating ripples, round 0, in levels of colour. `amount`: 1 is the usual. */
export function grainTile(amount: number): Float32Array {
  const S = GRAIN_SIDE;
  let seed = 12345;
  const chance = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const re = Float64Array.from({ length: S * S }, chance);
  const im = new Float64Array(S * S);
  transform(re, im, false);
  for (let y = 0, i = 0; y < S; y++) {
    const v = y < S / 2 ? y : y - S;
    for (let x = 0; x < S; x++, i++) {
      const u = x < S / 2 ? x : x - S;
      const round = Math.hypot(u, v);
      const turns = Math.atan2(v, u) - LEAN;
      const long = Math.exp(-(((round * SHORTEST) / S / 1.2) ** 4));
      const short = 1 - Math.exp(-(((round * LONGEST) / S / 1.2) ** 4));
      const strength =
        round === 0 ? 0 : (long * short * Math.exp(LYING * (Math.sin(turns) ** 2 - 1))) / round;
      re[i] *= strength;
      im[i] *= strength;
    }
  }
  transform(re, im, true);
  let squares = 0;
  for (const v of re) squares += v * v;
  const gain = (SPREAD * amount) / Math.sqrt(squares / re.length);
  return Float32Array.from(re, (v) => v * gain);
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
