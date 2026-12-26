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
import { chroma, okLab, okRgb, type Lab } from "./colour";
import { blur, smooth } from "./grid";
import type { Rgb } from "./recipe";

/** The distance at which the water is as deep as it gets, in the scale's own steps. */
export const DEEP_AT = 330;
/** A picture holds water up to this distance; the sea under it goes on from there. */
export const BAND = 32;
/** How softly the nearness of several coasts adds up. */
export const SOFT = 22;

/**
 * How much a coast this far off has to say about the colour between several. By the ratio of
 * the distances, so that the change from one sea to the next takes up the whole way between them.
 */
export const sayOf = (steps: number) =>
  Math.max(0, (Math.abs(steps) + 2) ** -3 - (DEEP_AT + 2) ** -3);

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

/**
 * The deep is a little darker and fuller than the painted open sea, whatever its
 * colour: the land is what is lit. By how it looks, so red stays red; and less so
 * for a bright sea, which stays bright.
 */
const DARKER = [0.94, 0.97];
const FULLER = [1.18, 1.04];
/** In radians: 9 degrees. */
const BLUER = 0.157;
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
  const deep = open ? deepOf(open) : PLAIN_DEEP;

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

function deepOf(open: Rgb): Rgb {
  const [light, a, b] = okLab(...open);
  const bright = smooth(0.35, 0.75, light);
  const [darker, fuller] = [DARKER, FULLER].map(([dark, pale]) => dark + (pale - dark) * bright);
  // A dark blue-green sea gets a little bluer with its depth, as real water does. No other colour turns.
  const at = wrap(hue([light, a, b]));
  const bluer = BLUER * (1 - bright) * smooth(3.3, 3.9, at) * (1 - smooth(4.35, 4.6, at));
  const full = Math.hypot(a, b) * fuller;
  return okRgb([light * darker, full * Math.cos(at + bluer), full * Math.sin(at + bluer)]);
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
  return water.deep[c] + (between(water.scale, c, distance) - water.deep[c]) * light;
}

function between(scale: Float32Array, c: number, distance: number): number {
  const at = Math.min(LENGTH - 1.001, distance * QUARTERS);
  const i = Math.floor(at);
  const a = scale[i * 3 + c];
  return a + (scale[i * 3 + 3 + c] - a) * (at - i);
}

/** The open sea that was painted, or null where none is seen. */
export function openOf({ steps, all }: PaintedSea): Rgb | null {
  return openSea(steps, all);
}

/**
 * The water's colours on the way to another sea's deep. Up to `BAND` they are its
 * own. From there light, fullness and hue each go over evenly: straight across, the way
 * from red to green would lead through grey.
 */
export function waterTo(water: Water, light: number, far: Rgb): (c: number, at: number) => number {
  const from = okLab(...water.deep);
  const to = okLab(...far);
  const turn = turnTo(hue(from), hue(to));
  // A grey has no hue of its own to turn: it goes the straight way.
  const round = smooth(0.01, 0.03, Math.min(chroma(from), chroma(to)));
  const scale = new Float32Array(LENGTH * 3);
  for (let i = 0; i < LENGTH; i++) {
    const own = [0, 1, 2].map((c) => waterAt(water, c, i / QUARTERS, light));
    const out = outward(i / QUARTERS);
    let made: ArrayLike<number> = own;
    if (out > 0) {
      const lab = okLab(own[0], own[1], own[2]);
      const full = Math.max(0, chroma(lab) + (chroma(to) - chroma(from)) * out);
      const at = hue(lab) + turn * out;
      const [a, b] = [1, 2].map((k) => {
        const straight = lab[k] + (to[k] - from[k]) * out;
        const turned = full * (k === 1 ? Math.cos(at) : Math.sin(at));
        return straight + (turned - straight) * round;
      });
      made = okRgb([lab[0] + (to[0] - from[0]) * out, a, b]);
    }
    // In the end it is that deep to the number.
    const end = smooth(0.9, 1, out);
    for (let c = 0; c < 3; c++) scale[i * 3 + c] = made[c] + (far[c] - made[c]) * end;
  }
  return (c, at) => between(scale, c, at);
}

/**
 * How far a map's own water has gone over into the ocean's, 0 to 1. It starts
 * right beyond the picture's strip of water and slows down towards the deep: half
 * of the way lies near the coast. An even S would keep red red for long and then
 * turn it in a narrow ring.
 */
export function outward(at: number): number {
  const t = Math.min(1, Math.max(0, (at - BAND) / (DEEP_AT - BAND)));
  return (1 - (1 - t) ** 2.6) * smooth(0, 0.12, t);
}

const hue = (v: Lab) => Math.atan2(v[2], v[1]);

/** Seas whose hues spread wider than this have no middle one that suits them all. */
const APART = 1.4;
/** Between red and green lie the colours of sand and mud. */
const MUD = Math.PI / 2;
const ROUND = 2 * Math.PI;
const wrap = (v: number) => ((v % ROUND) + ROUND) % ROUND;

/** From one hue to another: the short way, but a long one not through mud. From red to green it is blue between. */
function turnTo(from: number, to: number): number {
  const up = wrap(to - from);
  const short = up > Math.PI ? up - ROUND : up;
  if (Math.abs(short) < 1.75) return short;
  const mud = wrap(MUD - from);
  const crosses = short > 0 ? mud < short : mud > ROUND + short;
  if (!crosses) return short;
  return short > 0 ? short - ROUND : short + ROUND;
}

/**
 * The deep of a canvas with several seas: the middle one of their hues, of their light
 * and of their fullness, by how much sea there is of each. A mean of blue and red is
 * grey; the middle one is always a colour that one of them has. Seas too far
 * apart for that, such as red and green, meet in blue.
 */
export function sharedDeep(seas: { deep: Rgb; weight: number }[]): Rgb {
  const all = seas.map(({ deep, weight }) => {
    const lab = okLab(...deep);
    return { light: lab[0], full: chroma(lab), hue: wrap(hue(lab)), weight };
  });
  const coloured = all.filter((s) => s.full > 0.012);
  if (coloured.length === 0) {
    // Greys only: their mean is a grey too.
    const sum = seas.reduce((n, s) => n + s.weight, 0);
    const mean = [0, 1, 2].map((k) =>
      seas.reduce((n, s) => n + (okLab(...s.deep)[k] * s.weight) / sum, 0),
    );
    return okRgb(mean as unknown as Lab);
  }
  // The circle of hues is cut open where none of them is, at mud if that is free.
  const hues = coloured.map((s) => s.hue).sort((a, b) => a - b);
  let cut = 0;
  let widest = -1;
  let free = 0;
  hues.forEach((from, i) => {
    const gap = i + 1 < hues.length ? hues[i + 1] - from : hues[0] + ROUND - from;
    free = Math.max(free, gap);
    const width = gap + (wrap(MUD - from) < gap ? 1.5 : 0);
    if (width <= widest) return;
    widest = width;
    cut = from + gap / 2;
  });
  const at =
    ROUND - free > APART && hues.length > 1
      ? hue(okLab(...PLAIN_DEEP))
      : cut + middle(coloured.map((s) => ({ value: wrap(s.hue - cut), weight: s.weight })));
  const light = middle(all.map((s) => ({ value: s.light, weight: s.weight })));
  const full = middle(all.map((s) => ({ value: s.full, weight: s.weight })));
  return okRgb([light, full * Math.cos(at), full * Math.sin(at)]);
}

/** The value with half of the weight below it. */
function middle(all: { value: number; weight: number }[]): number {
  const sorted = [...all].sort((a, b) => a.value - b.value);
  let left = sorted.reduce((sum, s) => sum + s.weight, 0) / 2;
  for (const { value, weight } of sorted) if ((left -= weight) <= 1e-9) return value;
  return 0;
}
