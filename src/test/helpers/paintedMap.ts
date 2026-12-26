/**
 * An invented map picture made of numbers alone (R-122), so that its bytes are the
 * same on every computer: a frame, islands with a painted shore, a cape that runs
 * up to the right side, a few letters in the open sea, and brushwork in the water.
 */
export interface Painted {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface PaintedOptions {
  sea?: [number, number, number];
  land?: [number, number, number];
  /** Islands as parts of the picture: x, y, and the radius as a part of its width. */
  islands?: [number, number, number][];
  cape?: boolean;
  letters?: boolean;
  seed?: number;
}

export function paintedMap(width: number, height: number, opts: PaintedOptions = {}): Painted {
  const {
    sea = [24, 58, 84],
    land = [138, 115, 72],
    islands = [[0.46, 0.52, 0.14]],
    cape = true,
    letters = true,
    seed = 7,
  } = opts;
  const data = new Uint8Array(width * height * 4);
  const u = width / 1000;
  let state = seed;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const grain = ((state >>> 24) % 9) - 4;
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      // How far from the nearest coast, in thousandths of the width: below 0 on land.
      let shore = Infinity;
      for (const [cx, cy, r] of islands) {
        const far = Math.hypot(x - cx * width, y - cy * height) - r * width;
        shore = Math.min(shore, far / u);
      }
      if (cape) {
        const dy = Math.abs(y - 0.66 * height) - 0.08 * height;
        shore = Math.min(shore, Math.max(dy, 0.8 * width - x) / u);
      }
      let c: number[];
      if (edge < 30 * u) c = [201, 162, 39];
      else if (shore < 0) c = land.map((v) => v + grain);
      else {
        const pale = shore < 60 ? 1 - shore / 60 : 0;
        const line = shore > 6 && shore < 8 ? 24 : 0;
        c = sea.map((v, k) => v + [30, 46, 44][k] * pale + line + grain);
      }
      const letter =
        letters &&
        ((Math.abs(x - 0.22 * width) < 2.5 * u && Math.abs(y - 0.84 * height) < 14 * u) ||
          (Math.abs(x - 0.23 * width) < 12 * u && Math.abs(y - 0.84 * height) < 2.5 * u));
      if (letter) c = [240, 230, 208];
      for (let k = 0; k < 3; k++) data[i + k] = Math.min(255, Math.max(0, Math.round(c[k])));
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}
