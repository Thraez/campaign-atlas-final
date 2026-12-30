/**
 * Engine 2: which pixels are water, whatever its colour. The picture itself says
 * what its sea looks like, in three rounds:
 *
 * 1. The open sea: the calm colours that fill the most of what lies along the
 *    picture's sides. From them a line is drawn between water and all else, by
 *    colour and by how calm the paint is.
 * 2. The shades of that sea: the picture's colours go into a few tones, and a tone
 *    that hugs the sea all along and is of its hue is a shallow or a glow of it.
 * 3. What hangs together with the open sea, and not through a gap in the ink of a coast.
 *
 * Where the DM clicked on water, that is the sea, and nothing is guessed for it.
 *
 * PLAYER SAFETY. Only pixels in `kept` are read: those that are seen whole and
 * aren't left out. A click under the fog counts for nothing.
 */
import type { Point } from "../../../src/atlas/content/schema";
import { okLab } from "./colour";
import { blur, distanceTo, type Pixels } from "./grid";
import { eachPiece } from "./pieces";

/** So many of the pixels are looked at while it learns, along the longest side. */
const LEARN_SIDE = 256;
const GROUPS = 7;
const TONES = 32;
/** Beside the picture's sides, in thousandths: here a sea shows first. */
const RIM = 60;
/** Painted water is calmer than this. */
const CALM = 0.1;
/** Less colour than this has no hue. */
const GREY = 0.03;
/** How alike two hues are at least when they are one: the cosine between them. */
const SAME_HUE = 0.8;
/** A click says this much round it, in thousandths. */
const CLICK = 5;

export interface SeaLook {
  /** 1 where the picture is seen whole and not left out. */
  kept: Uint8Array;
  /** 1 where it isn't seen: water that ends there may go on. */
  unseen: Uint8Array;
  /** Pixels to what is left out. */
  inside: Float32Array;
  /** A thousandth of the longest side. */
  unit: number;
  /** Where the DM clicked on water, as parts of the picture. The first is the open sea. */
  clicks: readonly Point[];
}

/** 1 for each kept pixel that isn't water. */
export function notWater(picture: Pixels, look: SeaLook): Uint8Array {
  const { width, height } = picture;
  const { kept, unit } = look;
  const learned = learn(picture, look);
  if (!learned) return Uint8Array.from(kept);
  const { centres, isSea } = learned;
  const { fine } = colours(picture, kept, unit);
  const round = { width, height, look, clicks: clicked(look, width, height) };
  const core = learned.coreAt(width, kept);
  for (const spot of round.clicks) for (const i of spot) core[i] = 1;
  const water = new Uint8Array(kept.length);
  for (let i = 0; i < water.length; i++)
    water[i] = core[i] || (kept[i] && isSea[nearest(centres, fine, i)]) ? 1 : 0;
  dropApart(water, core, round);
  closeGaps(water, core, round);
  return water.map((w, i) => (kept[i] && !w ? 1 : 0));
}

/** Larger than this, a picture is looked at in half its size while it learns: four times as quick. */
const LARGE = 900;

/** Rounds 1 and 2: the open sea, and which of the picture's tones are water. */
function learn(picture: Pixels, look: SeaLook) {
  if (Math.max(picture.width, picture.height) > LARGE) {
    const half = halved(picture, look);
    const learned = learnAt(half.picture, half.look);
    return learned && { ...learned, coreAt: doubled(learned.core, half.picture) };
  }
  const learned = learnAt(picture, look);
  return learned && { ...learned, coreAt: () => learned.core };
}

function learnAt(picture: Pixels, look: SeaLook) {
  const { width, height } = picture;
  const { kept, unit } = look;
  const { lab, means, fine } = colours(picture, kept, unit);
  const wide = means(5 * unit);
  const level = wide(lab[0]);
  const squares = wide(lab[0].map((v) => v * v));
  const rough = level.map((v, i) => 2 * Math.sqrt(Math.max(0, squares[i] - v * v)));
  const soft = [...lab.map(means(Math.max(1, 2.2 * unit))), rough];

  const samples = sampled(width, height, kept);
  const round = { width, height, look, clicks: clicked(look, width, height) };
  const open = openSea(soft, samples, round);
  if (!open) return null;
  const { core, mean } = open;
  const { centres } = groupsOf(table(fine, samples), 3, TONES);
  const tone = new Uint8Array(kept.length);
  for (let i = 0; i < tone.length; i++) if (kept[i]) tone[i] = nearest(centres, fine, i);
  return { core, centres, isSea: shades({ centres, tone, rough, core, mean }, samples, round) };
}

/** A pixel of the half counts where all four of the whole do. */
function halved({ data, width: w, height: h }: Pixels, look: SeaLook) {
  const width = w >> 1;
  const height = h >> 1;
  const n = width * height;
  const small = new Uint8Array(n * 4);
  const kept = new Uint8Array(n);
  const unseen = new Uint8Array(n);
  const inside = new Float32Array(n);
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      const o = 2 * (y * w + x);
      const four = [o, o + 1, o + w, o + w + 1];
      inside[i] = look.inside[o] / 2;
      if (four.some((j) => look.unseen[j])) unseen[i] = 1;
      if (!four.every((j) => look.kept[j])) continue;
      kept[i] = 1;
      for (let c = 0; c < 4; c++)
        small[i * 4 + c] = Math.round(four.reduce((sum, j) => sum + data[j * 4 + c], 0) / 4);
    }
  return {
    picture: { data: small, width, height },
    look: { ...look, kept, unseen, inside, unit: look.unit / 2 },
  };
}

const doubled =
  (core: Uint8Array, half: Pixels) =>
  (width: number, kept: Uint8Array): Uint8Array =>
    kept.map((k, i) => {
      const x = (i % width) >> 1;
      const y = Math.floor(i / width) >> 1;
      return k && x < half.width && y < half.height ? core[y * half.width + x] : 0;
    });

interface Round {
  width: number;
  height: number;
  look: SeaLook;
  /** The pixels of each click that can be seen. */
  clicks: number[][];
}

/** Evenly spread pixels that are kept. */
function sampled(width: number, height: number, kept: Uint8Array): number[] {
  const step = Math.max(1, Math.floor(Math.max(width, height) / LEARN_SIDE));
  const at: number[] = [];
  for (let y = step >> 1; y < height; y += step)
    for (let x = step >> 1; x < width; x += step) if (kept[y * width + x]) at.push(y * width + x);
  return at;
}

/** The pixels of each click that can be seen. */
function clicked({ clicks, kept, unit }: SeaLook, width: number, height: number): number[][] {
  const r = Math.max(1, Math.round(CLICK * unit));
  return clicks.flatMap(([u, v]) => {
    const cx = Math.min(width - 1, Math.floor(u * width));
    const cy = Math.min(height - 1, Math.floor(v * height));
    if (!kept[cy * width + cx]) return [];
    const spot: number[] = [];
    for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++)
        if (kept[y * width + x] && Math.hypot(x - cx, y - cy) <= r) spot.push(y * width + x);
    return [spot];
  });
}

/**
 * The picture's colours as light, a and b, the last two doubled: hue says more than light.
 * `fine` is nearly as sharp as they are painted; `means` blurs more. Each is the mean of
 * the kept pixels alone.
 */
function colours({ data, width, height }: Pixels, kept: Uint8Array, unit: number) {
  const n = width * height;
  const lab = [0, 1, 2].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    if (!kept[i]) continue;
    const [light, a, b] = okLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    lab[0][i] = light;
    lab[1][i] = 2 * a;
    lab[2][i] = 2 * b;
  }
  const one = Float32Array.from(kept);
  const means = (sigma: number) => {
    const weight = blur(one, width, height, sigma);
    return (a: Float32Array) => {
      const soft = blur(a, width, height, sigma);
      for (let i = 0; i < n; i++) soft[i] = weight[i] > 1e-4 ? soft[i] / weight[i] : 0;
      return soft;
    };
  };
  return { lab, means, fine: lab.map(means(Math.max(1, unit))) };
}

const table = (maps: Float32Array[], at: number[]) =>
  Float32Array.from(
    { length: at.length * maps.length },
    (_, i) => maps[i % maps.length][at[Math.floor(i / maps.length)]],
  );

/** Round 1. Null when nothing in the picture looks like a sea. */
function openSea(soft: Float32Array[], at: number[], round: Round) {
  const { look, clicks, width, height } = round;
  const { kept, inside, unit } = look;
  const m = at.length;
  if (m < 8) return null;
  const rows = table(soft, at);
  const { centres, of } = groupsOf(rows, 4, GROUPS);
  const count = new Float64Array(GROUPS);
  const rim = new Float64Array(GROUPS);
  let rims = 0;
  for (let i = 0; i < m; i++) {
    count[of[i]]++;
    if (inside[at[i]] >= RIM * unit) continue;
    rim[of[i]]++;
    rims++;
  }
  /** A group and its like lie along the sides, and there is something else in the picture. */
  const fillsRim = (g: number) => {
    let along = 0;
    let other = 0;
    for (let i = 0; i < m; i++) {
      let d = 0;
      for (let k = 0; k < 3; k++) d += (rows[i * 4 + k] - centres[g * 4 + k]) ** 2;
      if (d > 0.1 ** 2) other++;
      if (d < 0.15 ** 2 && inside[at[i]] < RIM * unit) along++;
    }
    return along > 0.15 * rims && other > 0.05 * m;
  };
  let best = -1;
  if (clicks.length > 0) {
    const spot = soft.map((a) =>
      Float32Array.of(clicks[0].reduce((sum, i) => sum + a[i], 0) / clicks[0].length),
    );
    best = nearest(centres, spot, 0);
  } else {
    let top = 0;
    for (let g = 0; g < GROUPS; g++) {
      if (count[g] === 0) continue;
      const [, a, b, rough] = centres.subarray(g * 4, g * 4 + 4);
      const share = count[g] / m;
      if (!isBlue(a, b) && !(mayBeSea(a, b, rough) && fillsRim(g))) continue;
      const blue = 1 + 0.8 * Math.max(-1, Math.min(1, -b / 0.05));
      const score = ((rims ? rim[g] / rims : 0) + 0.3 * share) * Math.exp(-6 * rough) * blue;
      if (score <= top) continue;
      top = score;
      best = g;
    }
    if (best < 0) return null;
  }

  const mean = new Float64Array(4);
  for (let i = 0; i < m; i++)
    if (of[i] === best) for (let k = 0; k < 4; k++) mean[k] += rows[i * 4 + k] / count[best];
  let sea: Uint8Array = of.map((g) => (g === best ? 1 : 0));
  let line = lineBetween(rows, sea);
  for (let round = 0; round < 8 && line; round++) {
    const next = sea.map((_, i) => (sideOf(line!, soft, at[i]) > 0 ? 1 : 0));
    const moved = lineBetween(rows, next);
    if (!moved) break;
    sea = next;
    line = moved;
  }

  const core = new Uint8Array(kept.length);
  for (let i = 0; i < core.length; i++) {
    if (!kept[i] || Math.abs(soft[0][i] - mean[0]) >= 0.14) continue;
    // Without a line there is nothing but this one group.
    if (!line || sideOf(line, soft, i) > 0) core[i] = 1;
  }
  const near = blur(Float32Array.from(core), width, height, 4 * unit);
  const seen = blur(Float32Array.from(kept), width, height, 4 * unit);
  for (let i = 0; i < core.length; i++) if (near[i] < 0.6 * seen[i]) core[i] = 0;
  dropOtherHues(core, soft, mean, round);
  for (const spot of clicks) for (const i of spot) core[i] = 1;
  return { core, mean };
}

/**
 * A patch by itself as calm and dark as the sea, but of another hue, is no sea: a purple raven
 * on the land of a blue sea. A grey sea has no hue to go by.
 */
function dropOtherHues(
  core: Uint8Array,
  [, a, b]: Float32Array[],
  mean: Float64Array,
  { width, height }: Round,
): void {
  const own = Math.hypot(mean[1], mean[2]);
  if (own < GREY) return;
  eachPiece(core, width, height, (piece) => {
    let ax = 0;
    let bx = 0;
    for (const i of piece) {
      ax += a[i];
      bx += b[i];
    }
    const hue = (ax * mean[1] + bx * mean[2]) / (Math.hypot(ax, bx) * own + 1e-6);
    if (hue < SAME_HUE) for (const i of piece) core[i] = 0;
  });
}

/** Blue or cyan: a sea wherever it shows. */
const isBlue = (a: number, b: number) => b < -0.01 || (a < -0.02 && b < 0.01);

/**
 * Any other colour is only a sea when it is calm, and never one of sand, wood or
 * earth: most land is of those. On such a map the DM clicks on the sea.
 */
function mayBeSea(a: number, b: number, rough: number): boolean {
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  return rough < CALM && !(Math.hypot(a, b) > 0.02 && hue > 45 && hue < 115);
}

/**
 * How far a hue lies from the sea's towards that of sand and leaves, as a part of the way.
 * Land lies on that side of any sea, and glows on the other or near it.
 */
function towardsEarth(sea: [number, number], tone: [number, number]): number {
  const from = ([a, b]: [number, number]) => Math.atan2(b, a) - Math.PI / 2;
  const round = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
  const way = round(from(sea));
  return Math.max(0, 1 - (round(from(tone)) * Math.sign(way)) / Math.abs(way));
}

/** Round 2: which tones are the sea's. */
function shades(
  of: {
    centres: Float32Array;
    tone: Uint8Array;
    rough: Float32Array;
    core: Uint8Array;
    mean: Float64Array;
  },
  at: number[],
  { width, height, look, clicks }: Round,
): boolean[] {
  const { centres, tone, rough, core, mean } = of;
  const { kept, unit } = look;
  const members: number[][] = Array.from({ length: TONES }, () => []);
  for (const i of at) members[tone[i]].push(i);
  const own = Math.hypot(mean[1], mean[2]);
  const tones = members.map((all, t) => {
    const [light, a, b] = centres.subarray(t * 3, t * 3 + 3);
    const colour = Math.hypot(a, b);
    // A grey sea has no hue: its shades are grey too.
    const grey = own < GREY;
    return {
      hue: grey ? (colour < 0.05 ? 1 : 0) : (a * mean[1] + b * mean[2]) / (colour * own + 1e-6),
      earth: own < 0.09 ? 0 : towardsEarth([mean[1], mean[2]], [a, b]),
      colour: grey ? 1 : colour / own,
      off: Math.hypot(light - mean[0], a - mean[1], b - mean[2]),
      inCore: all.reduce((sum, i) => sum + core[i], 0) / (all.length || 1),
      // Most of it: what lies at an edge is rough whatever it is.
      calm: part(
        all.map((i) => rough[i]),
        0.35,
      ),
    };
  });
  const isSea = tones.map((t) => t.inCore > 0.3 || t.off < 0.05);
  for (const spot of clicks) isSea[tone[spot[spot.length >> 1]]] = true;

  for (let round = 0, more = true; more && round < 6; round++) {
    more = false;
    const sea = new Uint8Array(kept.length);
    for (let i = 0; i < sea.length; i++) sea[i] = core[i] || (kept[i] && isSea[tone[i]]) ? 1 : 0;
    dropApart(sea, core, { width, height, look, clicks });
    const toSea = distanceTo(sea, width, height);
    const joins = tones.map(({ hue, earth, colour, calm }, t) => {
      if (isSea[t] || members[t].length === 0) return false;
      const steps = members[t].map((i) => toSea[i] / unit);
      const half = part(steps, 0.5);
      const most = part(steps, 0.8);
      // A glow lies along the sea all over. Of a calm shallow of the same hue only half need to.
      const glow =
        colour > 0.5 &&
        ((earth < 0.26 && half < 8 && most < 8 + 14 * Math.min(1, colour)) ||
          (half < 3 && most < 8));
      const shallow =
        calm < CALM &&
        ((hue > 0.85 && colour > 0.35) || colour > 1.2) &&
        earth < 0.3 &&
        half < (calm < 0.08 ? 45 : 15);
      return hue > 0.45 && (glow || shallow);
    });
    joins.forEach((yes, t) => {
      if (yes) isSea[t] = more = true;
    });
  }
  return isSea;
}

/** The number below which this part of them lies. */
function part(all: number[], share: number): number {
  return all.sort((x, y) => x - y)[Math.floor(all.length * share)] ?? 1;
}

/**
 * Takes out what has the sea's colours and hangs together with no open sea: snow, a
 * hall's roof, a river. By the fog it stays, as the sea may go on there.
 */
function dropApart(water: Uint8Array, core: Uint8Array, { width, height, look }: Round): void {
  const { unseen } = look;
  const byFog = (i: number) => {
    const x = i % width;
    return (
      (x > 0 && unseen[i - 1]) ||
      (x < width - 1 && unseen[i + 1]) ||
      (i >= width && unseen[i - width]) ||
      (i + width < unseen.length && unseen[i + width])
    );
  };
  eachPiece(water, width, height, (piece) => {
    if (!piece.some((i) => core[i] || byFog(i))) for (const i of piece) water[i] = 0;
  });
}

/** Round 3: water that is only reached through a gap a few strokes wide is land. */
function closeGaps(water: Uint8Array, core: Uint8Array, round: Round): void {
  const { width, height, look } = round;
  const { kept, unit } = look;
  const bank = water.map((w, i) => (kept[i] && !w ? 1 : 0));
  const room = distanceTo(bank, width, height);
  const open = water.map((w, i) => (w && room[i] > 2 * unit ? 1 : 0));
  dropApart(open, core, round);
  const back = distanceTo(open, width, height);
  for (let i = 0; i < water.length; i++) if (back[i] > 3 * unit) water[i] = 0;
}

interface Line {
  way: Float64Array;
  cut: number;
}
/** Above 0 on the sea's side. */
function sideOf({ way, cut }: Line, maps: Float32Array[], i: number): number {
  let sum = -cut;
  for (let k = 0; k < way.length; k++) sum += way[k] * maps[k][i];
  return sum;
}

/** The line that parts two sorts of rows best (Fisher's), nearer to the narrower one. Null: one of them is empty. */
function lineBetween(rows: Float32Array, sea: Uint8Array): Line | null {
  const D = 4;
  const count = [0, 0];
  const mean = [new Float64Array(D), new Float64Array(D)];
  for (let i = 0; i < sea.length; i++) {
    count[sea[i]]++;
    for (let k = 0; k < D; k++) mean[sea[i]][k] += rows[i * D + k];
  }
  if (count[0] === 0 || count[1] === 0) return null;
  for (const s of [0, 1]) for (let k = 0; k < D; k++) mean[s][k] /= count[s];
  const spread = [new Float64Array(D * D), new Float64Array(D * D)];
  for (let i = 0; i < sea.length; i++) {
    const s = sea[i];
    for (let a = 0; a < D; a++)
      for (let b = 0; b < D; b++)
        spread[s][a * D + b] +=
          ((rows[i * D + a] - mean[s][a]) * (rows[i * D + b] - mean[s][b])) / count[s];
  }
  // Both spreads together, times the way, is the step from one mean to the other.
  const m = Array.from({ length: D }, (_, a) =>
    Float64Array.from({ length: D + 1 }, (_, b) =>
      b === D
        ? mean[1][a] - mean[0][a]
        : (spread[0][a * D + b] + spread[1][a * D + b]) / 2 + (a === b ? 1e-4 : 0),
    ),
  );
  for (let p = 0; p < D; p++)
    for (let r = 0; r < D; r++) {
      if (r === p) continue;
      const q = m[r][p] / m[p][p];
      for (let k = p; k <= D; k++) m[r][k] -= q * m[p][k];
    }
  const way = Float64Array.from(m, (row, a) => row[D] / row[a]);
  const [land, water] = mean.map((v) => way.reduce((sum, w, k) => sum + w * v[k], 0));
  const [wide, narrow] = spread.map((v) => {
    let sum = 0;
    for (let a = 0; a < D; a++) for (let b = 0; b < D; b++) sum += way[a] * way[b] * v[a * D + b];
    return Math.sqrt(Math.max(0, sum));
  });
  return { way, cut: (land * narrow + water * wide) / (wide + narrow || 1) };
}

/** The group whose centre is most like pixel `i` of these maps. */
function nearest(centres: Float32Array, maps: Float32Array[], i: number): number {
  const size = maps.length;
  let best = 0;
  let least = Infinity;
  for (let g = 0; g * size < centres.length; g++) {
    let d = 0;
    for (let k = 0; k < size; k++) {
      const off = maps[k][i] - centres[g * size + k];
      d += off * off;
    }
    if (d >= least) continue;
    least = d;
    best = g;
  }
  return best;
}

/** Rows of `size` numbers in `count` groups round their own means (k-means, from fixed starts). */
function groupsOf(rows: Float32Array, size: number, count: number) {
  const m = rows.length / size;
  const centres = new Float32Array(count * size);
  const gap = (i: number, g: number) => {
    let d = 0;
    for (let k = 0; k < size; k++) d += (rows[i * size + k] - centres[g * size + k]) ** 2;
    return d;
  };
  // It starts from the mean, then always from the middle of what is still far from every start.
  for (let i = 0; i < rows.length; i++) centres[i % size] += rows[i] / m;
  const least = new Float32Array(m).fill(Infinity);
  for (let g = 0; g + 1 < count; g++) {
    let left = 0;
    for (let i = 0; i < m; i++) {
      least[i] = Math.min(least[i], gap(i, g));
      left += least[i] / 2;
    }
    let i = 0;
    for (; i < m - 1; i++) if ((left -= least[i]) <= 0) break;
    centres.set(rows.subarray(i * size, i * size + size), (g + 1) * size);
  }
  const of = new Uint8Array(m);
  for (let round = 0; round < 12; round++) {
    const sums = new Float64Array(count * size);
    const sizes = new Uint32Array(count);
    for (let i = 0; i < m; i++) {
      let best = 0;
      let d = Infinity;
      for (let g = 0; g < count; g++) {
        const to = gap(i, g);
        if (to >= d) continue;
        d = to;
        best = g;
      }
      of[i] = best;
      sizes[best]++;
      for (let k = 0; k < size; k++) sums[best * size + k] += rows[i * size + k];
    }
    for (let g = 0; g < count; g++)
      if (sizes[g] > 0)
        for (let k = 0; k < size; k++) centres[g * size + k] = sums[g * size + k] / sizes[g];
  }
  return { centres, of };
}
