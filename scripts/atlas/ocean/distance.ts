/** Exact distances, for water that goes evenly outwards whatever way the coast runs (engine 2). */

/** Farther than any distance within a picture and round it. */
export const FAR = 1e5;

/** Where the parabolas over `x` and `v` cross. */
function meet(square: Float64Array, x: number, v: number): number {
  return (square[x] + x * x - square[v] - v * v) / (2 * (x - v));
}

/**
 * How far each pixel is from the nearest marked one, in pixels; `FAR` when there is none.
 * The usual two passes: down the columns, then the lowest parabola along each row.
 */
export function exactDistance(marked: Uint8Array, width: number, height: number): Float32Array {
  const d = new Float32Array(width * height);
  for (let x = 0; x < width; x++) {
    let far = FAR;
    for (let y = 0, i = x; y < height; y++, i += width) {
      far = marked[i] ? 0 : Math.min(FAR, far + 1);
      d[i] = far;
    }
    far = FAR;
    for (let y = height - 1, i = (height - 1) * width + x; y >= 0; y--, i -= width) {
      far = marked[i] ? 0 : Math.min(FAR, far + 1);
      if (far < d[i]) d[i] = far;
    }
  }
  const lowest = new Int32Array(width);
  const from = new Float64Array(width + 1);
  const square = new Float64Array(width);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) square[x] = d[row + x] * d[row + x];
    let k = 0;
    lowest[0] = 0;
    from[0] = -Infinity;
    from[1] = Infinity;
    for (let x = 1; x < width; x++) {
      let s = meet(square, x, lowest[k]);
      while (s <= from[k]) s = meet(square, x, lowest[--k]);
      lowest[++k] = x;
      from[k] = s;
      from[k + 1] = Infinity;
    }
    k = 0;
    for (let x = 0; x < width; x++) {
      while (from[k + 1] < x) k++;
      const off = x - lowest[k];
      d[row + x] = Math.min(FAR, Math.sqrt(off * off + square[lowest[k]]));
    }
  }
  return d;
}

/** Gives each pixel that isn't in `known` the value of a known one near it. False: there is none. */
export function spreadKnown(
  a: Float32Array,
  known: Uint8Array,
  width: number,
  height: number,
): boolean {
  const d = new Float32Array(a.length);
  let any = false;
  for (let i = 0; i < d.length; i++) {
    d[i] = known[i] ? 0 : FAR;
    if (known[i]) any = true;
  }
  if (!any) return false;
  const take = (i: number, from: number, step: number) => {
    if (d[from] + step >= d[i]) return;
    d[i] = d[from] + step;
    a[i] = a[from];
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (d[i] === 0) continue;
      if (x > 0) take(i, i - 1, 1);
      if (y === 0) continue;
      take(i, i - width, 1);
      if (x > 0) take(i, i - width - 1, Math.SQRT2);
      if (x < width - 1) take(i, i - width + 1, Math.SQRT2);
    }
  }
  for (let y = height - 1, i = d.length - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--, i--) {
      if (d[i] === 0) continue;
      if (x < width - 1) take(i, i + 1, 1);
      if (y === height - 1) continue;
      take(i, i + width, 1);
      if (x > 0) take(i, i + width - 1, Math.SQRT2);
      if (x < width - 1) take(i, i + width + 1, Math.SQRT2);
    }
  }
  return true;
}
