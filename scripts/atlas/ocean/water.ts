/**
 * Engine 2: the colours of the water, from the shore down to the deep. The
 * colours near the shore are the maps' own: how their painters' sea goes with
 * its distance from the coast. From there one even way leads to the deep.
 *
 * A map has one such scale for all its pictures. What stands in a picture goes
 * no farther than `BAND`, and up to there the scale is the same on every canvas
 * the picture is shown on; only beyond it does the canvas's own deep come in.
 * That is why no line shows where a picture ends.
 */
import { blur, smooth } from "./grid";
import type { Rgb } from "./recipe";

/** The distance at which the water is as deep as it gets, in the scale's own steps. */
export const DEEP_AT = 330;
/** A picture holds water up to this distance; the sea under it goes on from there. */
export const BAND = 32;
/** How softly the nearness of several coasts adds up. */
export const SOFT = 22;

/** How the sea is painted, by its distance to the coast in thousandths of the picture. */
export interface PaintedSea {
  /** For each step from the coast: the sums of red, green and blue, and how much there is. */
  steps: Float64Array;
  /** The same for all sea that is seen, however far from a coast. */
  all: Float64Array;
}
export const STEPS = 90;

export interface Water {
  /** Red, green and blue for each quarter step. */
  scale: Float32Array;
  deep: Rgb;
}

/** Darker, and bluer with it, than the painted open sea: the land is what is lit. */
const DARKER: Rgb = [0.78, 0.88, 1];
/** A map that shows no sea at all: dark water, a little paler at its shore. */
const PLAIN_DEEP: Rgb = [14, 32, 46];
const PLAIN_SHORE: Rgb = [38, 66, 80];
/** From here to there the painted sea counts as open. */
const OPEN_FROM = 60;
const OPEN_TO = 85;
/** Less than this (in square steps) says nothing about a colour. */
const ENOUGH = 60;

const QUARTERS = 4;
const LENGTH = (DEEP_AT + 20) * QUARTERS;

export function makeWater(seas: PaintedSea[]): Water {
  const steps = new Float64Array(STEPS * 4);
  const all = new Float64Array(4);
  for (const sea of seas) {
    for (let i = 0; i < steps.length; i++) steps[i] += sea.steps[i];
    for (let i = 0; i < 4; i++) all[i] += sea.all[i];
  }
  const near = paintedNear(steps);
  const open = openSea(steps, all);
  const deep: Rgb = open
    ? [open[0] * DARKER[0], open[1] * DARKER[1], open[2] * DARKER[2]]
    : PLAIN_DEEP;

  const scale = new Float32Array(LENGTH * 3);
  for (let c = 0; c < 3; c++) {
    const own = near?.map((s) => s[c]);
    const lit = own ? own[6] : PLAIN_SHORE[c];
    const line = new Float32Array(LENGTH);
    for (let i = 0; i < LENGTH; i++) {
      const v = i / QUARTERS;
      const even =
        deep[c] + (lit - deep[c]) * (0.46 * Math.exp(-v / 20) + 0.54 * Math.exp(-v / 85));
      if (!own) line[i] = even;
      else {
        const at = Math.min(STEPS - 2, Math.floor(v));
        const part = Math.min(1, v - at);
        const painted = own[at] * (1 - part) + own[at + 1] * part;
        line[i] = painted + (even - painted) * smooth(3, 22, v);
      }
    }
    const soft = blur(line, LENGTH, 1, 6);
    for (let i = 0; i < LENGTH; i++) {
      const down = smooth(220, DEEP_AT, i / QUARTERS);
      scale[i * 3 + c] = soft[i] + (deep[c] - soft[i]) * down;
    }
  }
  return { scale, deep };
}

/** The painted colour at each step; the gaps take the nearest step that has one. */
function paintedNear(steps: Float64Array): Rgb[] | null {
  const own: (Rgb | null)[] = Array.from({ length: STEPS }, (_, s) => {
    const n = steps[s * 4 + 3];
    return n >= 1 ? [steps[s * 4] / n, steps[s * 4 + 1] / n, steps[s * 4 + 2] / n] : null;
  });
  // The shoreline itself is drawn in ink.
  own[0] = own[1] = own[2] = null;
  if (own.every((s) => s === null)) return null;
  return own.map((s, i) => {
    for (let far = 0; !s; far++) s = own[i + far] ?? own[i - far] ?? null;
    return s;
  });
}

function openSea(steps: Float64Array, all: Float64Array): Rgb | null {
  const sum = [0, 0, 0, 0];
  const add = (s: number) => {
    for (let c = 0; c < 4; c++) sum[c] += steps[s * 4 + c];
  };
  for (let s = OPEN_FROM; s < OPEN_TO; s++) add(s);
  // Narrow waters only: the farthest there is.
  if (sum[3] < ENOUGH) for (let s = STEPS - 1; s >= OPEN_TO; s--) add(s);
  for (let s = OPEN_FROM - 1; s > 2 && sum[3] < ENOUGH; s--) add(s);
  const from = sum[3] > 0 ? sum : all;
  return from[3] > 0 ? [from[0] / from[3], from[1] / from[3], from[2] / from[3]] : null;
}

/**
 * The water's colour, one of red, green and blue, at a distance. `light`: 1 as
 * painted, 0 no paler at the shore than in the deep.
 */
export function waterAt(water: Water, c: number, distance: number, light: number): number {
  const at = Math.min(LENGTH - 1.001, distance * QUARTERS);
  const i = Math.floor(at);
  const a = water.scale[i * 3 + c];
  const v = a + (water.scale[i * 3 + 3 + c] - a) * (at - i);
  return water.deep[c] + (v - water.deep[c]) * light;
}
