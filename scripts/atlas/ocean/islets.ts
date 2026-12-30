/**
 * Engine 2: which of the small pieces that aren't water are islands. A letter, a
 * ship or a crab is as large as an islet, so its size doesn't tell. Two things do:
 *
 * - An islet is a full blot. A sign is made of strokes.
 * - Ink is made to be read, so it stands out far from the sea. An islet is painted
 *   about as light as the land, and the water round it is as pale as at any coast.
 *
 * What is no islet stays what it was: a sign in the sea. So a white rock in a dark sea
 * may be missed, but no name gets a beach.
 *
 * PLAYER SAFETY. Only water and pieces that are seen whole are read.
 */
import { okLab } from "./colour";
import { distanceTo, type Pixels } from "./grid";

/** Smaller than this, in square thousandths, it is a dot of paint. */
const LEAST = 17;
/** How much of a piece the largest circle in it fills: a stroke's is a small part. */
const FULL = 0.35;
/** So far from the sea's light, in OKLab, is ink. */
const INK = 0.225;
/** The water by an islet is lighter than the open sea by this at least. */
const PALE = 0.005;

interface Look {
  /** 1 for all that isn't water. */
  notSea: Uint8Array;
  /** 1 for water that is seen whole. */
  water: (i: number) => boolean;
  unit: number;
}

/** Says of a piece (its pixels) whether it is an islet. */
export function isletFinder({ data, width, height }: Pixels, { notSea, water, unit }: Look) {
  const toSea = distanceTo(
    notSea.map((v) => (v ? 0 : 1)),
    width,
    height,
  );
  const light = (i: number) => okLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])[0];
  const reach = Math.ceil(12 * unit);
  const shore = Math.max(1, Math.round(3 * unit));

  return (piece: Int32Array): boolean => {
    if (piece.length < Math.max(8, LEAST * unit * unit)) return false;
    let r = 0;
    for (const i of piece) r = Math.max(r, toSea[i]);
    if (Math.PI * r * r < FULL * piece.length) return false;

    const box = { x0: width, y0: height, x1: 0, y1: 0 };
    for (const i of piece) {
      const x = i % width;
      const y = (i - x) / width;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
    const x0 = Math.max(0, box.x0 - reach);
    const y0 = Math.max(0, box.y0 - reach);
    const w = Math.min(width, box.x1 + reach + 1) - x0;
    const h = Math.min(height, box.y1 + reach + 1) - y0;
    const here = new Uint8Array(w * h);
    for (const i of piece) here[(Math.floor(i / width) - y0) * w + (i % width) - x0] = 1;
    const toPiece = distanceTo(here, w, h);
    const near = { sum: 0, count: 0 };
    const all = { sum: 0, count: 0 };
    for (let k = 0; k < here.length; k++) {
      const i = (y0 + Math.floor(k / w)) * width + x0 + (k % w);
      if (!water(i)) continue;
      const v = light(i);
      all.sum += v;
      all.count++;
      if (toPiece[k] > shore) continue;
      near.sum += v;
      near.count++;
    }
    if (near.count === 0) return false;
    const sea = all.sum / all.count;
    if (near.sum / near.count - sea < PALE) return false;
    const off = Array.from(piece, (i) => Math.abs(light(i) - sea)).sort((a, b) => a - b);
    return off[Math.floor(0.9 * off.length)] < INK;
  };
}
