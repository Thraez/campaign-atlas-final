/**
 * Step 4: one small picture of the sea's colour for a whole canvas (the ocean,
 * or a map). Each blended picture's own sea colour flows out over the base
 * colour, narrow and wide at once, and is gone before the picture ends.
 *
 * The tint is clear where the base colour is alone: its edge can't be seen,
 * and the water drawn on the base goes on under it.
 */
import { blur, distanceTo, smooth, type Pixels } from "./grid";
import { LAND, SEA, type Mask } from "./landMask";
import type { Rgb, SeaRecipe } from "./recipe";

/** A picture's sea in few cells: RGB is its colour, A how much of the cell is sea. */
export type SeaSample = Pixels;

/** The longest side of a sample, in cells. */
const SAMPLE_SIDE = 96;
/** The longest side of a tint, in pixels. */
export const TINT_SIDE = 384;

/**
 * The colours of the picture's open sea. Only pixels well away from land, from
 * letters and from what is left out count: their edges hold other colours.
 */
export function seaSample(picture: Pixels, mask: Mask): SeaSample {
  const { width, height, unit, kind, inside } = mask;
  const land = new Uint8Array(kind.length);
  for (let i = 0; i < land.length; i++) land[i] = kind[i] === LAND ? 1 : 0;
  const toLand = distanceTo(land, width, height);
  const toSign = distanceTo(mask.notSea, width, height);

  const step = Math.max(1, Math.max(width, height) / SAMPLE_SIDE);
  const cols = Math.max(1, Math.round(width / step));
  const rows = Math.max(1, Math.round(height / step));
  const sums = new Float64Array(cols * rows * 4);
  const sizes = new Uint32Array(cols * rows);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++, i++) {
      const cell = row * cols + Math.min(cols - 1, Math.floor((x * cols) / width));
      sizes[cell]++;
      if (kind[i] !== SEA || inside[i] <= 9 * unit) continue;
      if (toLand[i] <= 22 * unit || toSign[i] <= 7 * unit) continue;
      for (let c = 0; c < 3; c++) sums[cell * 4 + c] += picture.data[i * 4 + c];
      sums[cell * 4 + 3]++;
    }
  }
  const data = new Uint8Array(cols * rows * 4);
  for (let cell = 0; cell < sizes.length; cell++) {
    const count = sums[cell * 4 + 3];
    const share = Math.round((count / sizes[cell]) * 255);
    if (share === 0) continue;
    for (let c = 0; c < 3; c++) data[cell * 4 + c] = Math.round(sums[cell * 4 + c] / count);
    data[cell * 4 + 3] = share;
  }
  return { data, width: cols, height: rows };
}

export interface PlacedSea {
  sea: SeaSample;
  /** Where the picture's top left, top right and bottom left corners lie on the canvas. */
  corners: [[number, number], [number, number], [number, number]];
}

export interface Tint {
  /** The sea far from every map. */
  color: Rgb;
  /** The tint and its place on the canvas; null when no picture has any sea. */
  picture: (Pixels & { x: number; y: number; w: number; h: number }) | null;
}

/** Each flow: its width beside a picture's size, and how strong it is. */
const FLOWS = [
  [0.02, 1],
  [0.07, 0.3],
  [0.18, 0.12],
  [0.4, 0.05],
] as const;
/** The base colour's weight against the flows. */
const BASE = 0.004;

export function seaTint(pictures: PlacedSea[], recipe: SeaRecipe): Tint | null {
  if (pictures.length === 0) return null;
  // A picture with no sea to show (all land, or all under fog) must not move anything either.
  const placed = pictures.filter(({ sea }) => sea.data.some((v, i) => i % 4 === 3 && v > 0));
  const color = recipe.color ?? meanColor(placed);
  if (!color) return null;
  if (placed.length === 0) return { color, picture: null };

  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  let sizes = 0;
  for (const { corners } of placed) {
    const [o, right, down] = corners;
    for (const [x, y] of [o, right, down, [right[0] + down[0] - o[0], right[1] + down[1] - o[1]]]) {
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
    sizes += Math.sqrt(areaOf(corners));
  }
  const reach = (sizes / placed.length) * recipe.reach * 2;
  const pad = 1.2 * reach;
  const x = box.x0 - pad;
  const y = box.y0 - pad;
  const w = box.x1 - box.x0 + 2 * pad;
  const h = box.y1 - box.y0 + 2 * pad;
  const cell = Math.max(w, h) / TINT_SIDE;
  const width = Math.max(1, Math.round(w / cell));
  const height = Math.max(1, Math.round(h / cell));

  const sums = [0, 1, 2, 3].map(() => new Float32Array(width * height));
  for (const p of placed) spread(p, sums, { x, y, cell, width, height });
  const flow = [0, 1, 2, 3].map(() => new Float32Array(width * height));
  let any = false;
  for (const [size, strength] of FLOWS) {
    const sigma = Math.max(1, (size * reach) / cell);
    sums.forEach((s, c) => {
      const soft = blur(s, width, height, sigma);
      for (let i = 0; i < soft.length; i++) flow[c][i] += soft[i] * strength;
    });
  }

  const data = new Uint8Array(width * height * 4);
  const rim = Math.max(1, (0.4 * pad) / cell);
  for (let row = 0, i = 0; row < height; row++) {
    for (let col = 0; col < width; col++, i++) {
      const sea = flow[3][i];
      const edge = Math.min(col, width - 1 - col, row, height - 1 - row);
      const a = Math.round((sea / (sea + BASE)) * smooth(0, rim, edge) * 255);
      if (!(a > 0)) continue;
      any = true;
      for (let c = 0; c < 3; c++) {
        data[i * 4 + c] = Math.min(255, Math.max(0, Math.round(flow[c][i] / sea)));
      }
      data[i * 4 + 3] = a;
    }
  }
  return { color, picture: any ? { data, width, height, x, y, w, h } : null };
}

const areaOf = ([o, r, d]: PlacedSea["corners"]) =>
  Math.abs((r[0] - o[0]) * (d[1] - o[1]) - (r[1] - o[1]) * (d[0] - o[0]));

/** The mean colour of all sea, by its size on the canvas. */
function meanColor(placed: PlacedSea[]): Rgb | null {
  const sum = [0, 0, 0, 0];
  for (const { sea, corners } of placed) {
    const cell = areaOf(corners) / (sea.width * sea.height);
    for (let i = 0; i < sea.data.length; i += 4) {
      const weight = sea.data[i + 3] * cell;
      for (let c = 0; c < 3; c++) sum[c] += sea.data[i + c] * weight;
      sum[3] += weight;
    }
  }
  if (!(sum[3] > 0)) return null;
  return [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]].map(Math.round) as unknown as Rgb;
}

/** Adds a picture's sea to the cells it lies on: its colours, and how much of each cell it fills. */
function spread(
  { sea, corners }: PlacedSea,
  sums: Float32Array[],
  on: { x: number; y: number; cell: number; width: number; height: number },
): void {
  const [o, r, d] = corners;
  // Points close enough that no cell under the picture is missed.
  const fine = (a: number[], b: number[], cells: number) =>
    Math.max(1, Math.ceil((2 * Math.hypot(b[0] - a[0], b[1] - a[1])) / (cells * on.cell)));
  const nx = fine(o, r, sea.width);
  const ny = fine(o, d, sea.height);
  const cols = sea.width * nx;
  const rows = sea.height * ny;
  const share = areaOf(corners) / (cols * rows) / (on.cell * on.cell) / 255;
  for (let row = 0; row < rows; row++) {
    const v = (row + 0.5) / rows;
    for (let col = 0; col < cols; col++) {
      const from = (Math.floor(row / ny) * sea.width + Math.floor(col / nx)) * 4;
      const weight = sea.data[from + 3] * share;
      if (weight === 0) continue;
      const u = (col + 0.5) / cols;
      const cx = Math.floor((o[0] + (r[0] - o[0]) * u + (d[0] - o[0]) * v - on.x) / on.cell);
      const cy = Math.floor((o[1] + (r[1] - o[1]) * u + (d[1] - o[1]) * v - on.y) / on.cell);
      if (cx < 0 || cy < 0 || cx >= on.width || cy >= on.height) continue;
      const to = cy * on.width + cx;
      for (let c = 0; c < 3; c++) sums[c][to] += sea.data[from + c] * weight;
      sums[3][to] += weight;
    }
  }
}
