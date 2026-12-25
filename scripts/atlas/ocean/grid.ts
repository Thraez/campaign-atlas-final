/**
 * What the steps of the sea engine share: soft blurs, distances and noise on
 * plain arrays, one number for each pixel, row by row. No files, no sharp, no
 * clock and no `Math.random`: the same input gives the same bytes.
 */

/** RGBA pixels, four bytes each. */
export interface Pixels {
  data: Uint8Array;
  width: number;
  height: number;
}

/** 0 at `from`, 1 at `to`, and an S between them. */
export function smooth(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** The mean of the `2r + 1` numbers round each one, along one axis. Past the edge the edge goes on. */
function boxPass(
  from: Float32Array,
  to: Float32Array,
  lines: number,
  length: number,
  lineStep: number,
  step: number,
  r: number,
): void {
  const n = 2 * r + 1;
  const last = length - 1;
  for (let line = 0; line < lines; line++) {
    const o = line * lineStep;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += from[o + Math.min(last, Math.max(0, i)) * step];
    for (let i = 0; i < length; i++) {
      to[o + i * step] = sum / n;
      sum +=
        from[o + Math.min(last, i + r + 1) * step] -
        from[o + Math.min(last, Math.max(0, i - r)) * step];
    }
  }
}

/** A near-Gaussian blur, as three box blurs: its cost doesn't grow with its width. */
export function blur(a: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.floor(sigma * 0.98));
  const from = Float32Array.from(a);
  const to = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxPass(from, to, height, width, width, 1, r);
    boxPass(to, from, width, height, 1, width, r);
  }
  return from;
}

/** How far each pixel is from the nearest marked one, in pixels; very far when there is none. */
export function distanceTo(marked: Uint8Array, width: number, height: number): Float32Array {
  const d = new Float32Array(marked.length);
  for (let i = 0; i < d.length; i++) d[i] = marked[i] ? 0 : 1e9;
  const side = 1;
  const corner = Math.SQRT2;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + side);
      if (y > 0) {
        v = Math.min(v, d[i - width] + side);
        if (x > 0) v = Math.min(v, d[i - width - 1] + corner);
        if (x < width - 1) v = Math.min(v, d[i - width + 1] + corner);
      }
      d[i] = v;
    }
  }
  for (let y = height - 1, i = d.length - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--, i--) {
      let v = d[i];
      if (x < width - 1) v = Math.min(v, d[i + 1] + side);
      if (y < height - 1) {
        v = Math.min(v, d[i + width] + side);
        if (x > 0) v = Math.min(v, d[i + width - 1] + corner);
        if (x < width - 1) v = Math.min(v, d[i + width + 1] + corner);
      }
      d[i] = v;
    }
  }
  return d;
}

/** Soft noise round 0 with a spread of 1, its bumps about `size` pixels wide. */
function noise(width: number, height: number, size: number, seed: number): Float32Array {
  const a = new Float32Array(width * height);
  let state = seed >>> 0;
  for (let i = 0; i < a.length; i++) {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    a[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }
  const soft = blur(a, width, height, size);
  let squares = 0;
  for (const v of soft) squares += v * v;
  const spread = Math.sqrt(squares / soft.length) || 1;
  for (let i = 0; i < soft.length; i++) soft[i] /= spread;
  return soft;
}

/** The unevenness of a picture's edge: wide bays and small nicks. */
export interface EdgeNoise {
  wide: Float32Array;
  fine: Float32Array;
}

/** `seed` comes from the picture itself, so a map always gets the same coast. */
export function edgeNoise(width: number, height: number, unit: number, seed: number): EdgeNoise {
  return {
    wide: noise(width, height, 9 * unit, seed),
    fine: noise(width, height, 2.5 * unit, seed ^ 0x5bd1e995),
  };
}
