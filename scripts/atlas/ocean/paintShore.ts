/**
 * Engine 2, one picture's own pixels: its land, and the water close to its
 * coast. The water stands whole at the shore and goes clear by `BAND`, over the
 * same colours in the sea below it (`softSea.ts`), so it has no end to see.
 */
import { grainAt } from "./grain";
import { smooth, type Pixels } from "./grid";
import { after, backwards, stepsAt, toCanvas, type PlacedShore } from "./placed";
import type { Rgb } from "./recipe";
import type { ShorePlan } from "./shore";
import { BAND, SOFT, sayOf, waterAt, type Water } from "./water";

/** The beach of land that was cut. */
const SAND: Rgb = [92, 78, 54];
/** The water is whole up to here. */
const WHOLE = 6;
/** A thing in the open sea shows as far as it stands out from the water round it. */
const FAINT = 12;
const CLEAR = 45;

export interface Surroundings {
  /** The water of this picture's own sea. */
  water: Water;
  grain: Float32Array;
  /** How many pixels of the grain lie in one of the plan's. */
  grainStep: number;
  /** This picture on its map, and the others there that are near it. */
  own: PlacedShore;
  beside: (PlacedShore & { water: Water })[];
}

/** For each pixel of the plan: how much water it holds, at which step, and how light. */
function waterRound(plan: ShorePlan, { own, water, beside }: Surroundings) {
  const { width, height, unit, toCoast, seen, shore } = plan;
  const n = width * height;
  const whole = new Float32Array(n);
  const step = new Float32Array(n);
  const light = new Float32Array(n).fill(shore.light);
  /** Where the sea of a picture beside this one has another colour: how much of it is here. */
  const others = new Map<Water, Float32Array>();
  for (const p of beside)
    if (p.water !== water && !others.has(p.water)) others.set(p.water, new Float32Array(n));
  const moves = beside.map((p) => ({
    shore: p.shore,
    part: others.get(p.water),
    move: after(toCanvas({ shore, corners: own.corners }), backwards(toCanvas(p))),
  }));
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const mine = (toCoast[i] / unit) * shore.stretch;
      step[i] = Math.min(mine, 1000);
      if (mine >= BAND || !seen[i]) continue;
      // Nothing may stand at the picture's edge, or it would show there.
      const edge = Math.min(x, width - 1 - x, y, height - 1 - y);
      let w = (1 - smooth(WHOLE, BAND, mine)) * smooth(0, 10 * unit, edge);
      let near = Math.exp(-mine / SOFT);
      let says = sayOf(mine);
      let lit = says * shore.light;
      for (const { shore: other, move, part } of moves) {
        const u = (x + 0.5) / unit;
        const v = (y + 0.5) / unit;
        const at = stepsAt(
          other,
          move[0] * u + move[2] * v + move[4],
          move[1] * u + move[3] * v + move[5],
        );
        if (at === null) continue;
        // The land of a picture below this one isn't flooded.
        w *= smooth(-3, 3, at);
        near += Math.exp(-Math.abs(at) / SOFT);
        const say = sayOf(at);
        says += say;
        lit += say * other.light;
        if (part) part[i] += say;
      }
      whole[i] = w;
      step[i] = Math.max(0, -SOFT * Math.log(near));
      light[i] = lit / says;
      for (const part of others.values()) part[i] /= says;
    }
  }
  return { whole, step, light, others: [...others] };
}

/** Paints the picture in place. A pixel that shows nothing is zeroed whole. */
export function paintShore(picture: Pixels, plan: ShorePlan, round: Surroundings): void {
  const { data, width, height } = picture;
  const { whole, step, light, others } = waterRound(plan, round);
  const { land, rim, lines, signs, level } = plan;
  const { water, grain } = round;
  const w = plan.width;
  const cols = between(width, w);
  const rows = between(height, plan.height);
  const spot: Spot = { tl: 0, tr: 0, bl: 0, br: 0, fx: 0, fy: 0 };
  const toGrain = (w / width) * round.grainStep;
  for (let y = 0, p = 0; y < height; y++) {
    const top = rows.at[y] * w;
    const low = rows.next[y] * w;
    const fy = rows.part[y];
    for (let x = 0; x < width; x++, p += 4) {
      const own = data[p + 3];
      if (own === 0) {
        data[p] = data[p + 1] = data[p + 2] = 0;
        continue;
      }
      const l = cols.at[x];
      const r = cols.next[x];
      const fx = cols.part[x];
      // Its place among the plan's pixels, one object for all: a million functions take their time.
      spot.tl = top + l;
      spot.tr = top + r;
      spot.bl = low + l;
      spot.br = low + r;
      spot.fx = fx;
      spot.fy = fy;

      let solid = readAt(spot, land);
      const sign = readAt(spot, signs);
      if (sign > 0 && solid < 1) {
        let off = 0;
        for (let k = 0; k < 3; k++)
          off = Math.max(off, Math.abs(data[p + k] - readAt(spot, level[k])));
        solid = Math.max(solid, sign * smooth(FAINT, CLEAR, off));
      }
      solid *= own / 255;
      // Only where the picture is seen whole: the soft edge of fog is no shore.
      const wet = own === 255 ? readAt(spot, whole) * (1 - solid) : 0;
      const both = solid + wet;
      const alpha = Math.round(both * 255);
      if (alpha === 0) {
        data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0;
        continue;
      }
      const sand = solid > 0 ? readAt(spot, rim) : 0;
      if (wet > 0) {
        const at = readAt(spot, step);
        const lit = readAt(spot, light);
        const line = readAt(spot, lines);
        const ripple =
          line < 1
            ? (1 - line) * grainAt(grain, (x + 0.5) * toGrain - 0.5, (y + 0.5) * toGrain - 0.5)
            : 0;
        for (let k = 0; k < 3; k++) {
          const painted = data[p + k];
          const own = waterAt(water, k, at, lit);
          let tone = own;
          for (const [w, part] of others) {
            const share = readAt(spot, part);
            if (share > 0) tone += share * (waterAt(w, k, at, lit) - own);
          }
          const sea = tone + ripple + (line > 0 ? line * (painted - readAt(spot, level[k])) : 0);
          const ground = painted + (SAND[k] - painted) * sand;
          data[p + k] = byte((ground * solid + sea * wet) / both);
        }
      } else if (sand > 0) {
        for (let k = 0; k < 3; k++)
          data[p + k] = byte(data[p + k] + (SAND[k] - data[p + k]) * sand);
      }
      data[p + 3] = alpha;
    }
  }
}

/** The four numbers a pixel lies between, and how far it is to the right and the lower ones. */
interface Spot {
  tl: number;
  tr: number;
  bl: number;
  br: number;
  fx: number;
  fy: number;
}

function readAt({ tl, tr, bl, br, fx, fy }: Spot, m: Float32Array): number {
  return (m[tl] * (1 - fx) + m[tr] * fx) * (1 - fy) + (m[bl] * (1 - fx) + m[br] * fx) * fy;
}

const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));

/** For each of `size` pixels, the two of `from` it lies between and how far it is to the second. */
function between(size: number, from: number) {
  const at = new Int32Array(size);
  const next = new Int32Array(size);
  const part = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const v = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / size - 0.5));
    at[i] = Math.floor(v);
    next[i] = Math.min(from - 1, at[i] + 1);
    part[i] = v - at[i];
  }
  return { at, next, part };
}
