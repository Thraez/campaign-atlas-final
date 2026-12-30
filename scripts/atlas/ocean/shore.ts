/**
 * Engine 2, one picture: which of its land shows, and how far every spot in it
 * and round it is from its coast. The water isn't taken from the picture. Only
 * its fine lines close to the shore stay, and what is written in the sea.
 *
 * PLAYER SAFETY. `picture` is what this campaign gets, after the fog. A pixel
 * that isn't seen whole is neither land nor sea, and where land ends because
 * the fog begins there is no coast: only seen sea beside seen land makes one,
 * or land that was cut. So the fog's edge has no pale water, and what comes out
 * is the same whatever lies under it. A picture that shows no coast gives the
 * sea nothing, not even its place.
 */
import { cleanPatch, type Patch } from "./grain";
import { exactDistance, FAR, spreadKnown } from "./distance";
import { blur, distanceTo, edgeNoise, smooth, type Pixels } from "./grid";
import { LAND, landMask, LEFT_OUT, SEA, UNSEEN, type Mask } from "./landMask";
import { eachPiece } from "./pieces";
import { FADE, GLOW, type BlendRecipe } from "./recipe";
import { DEEP_AT, STEPS, type PaintedSea } from "./water";

/** What the sea and the pictures beside it need of a picture: little, so it can be kept. */
export interface Shore {
  /** The picture's size in thousandths of its longest side: every length here is in them. */
  width: number;
  height: number;
  /** One pixel of the steps' size. */
  pixel: number;
  /**
   * How far each spot is from the coast, in eighths, below 0 on land; from `-pad`
   * on, `CELL` apart. Null when no coast is seen.
   */
  far: { data: Int16Array; width: number; height: number; pad: number } | null;
  /** The part of the picture its coasts lie in. */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** What a length is multiplied by to be a step of the water's scale. */
  stretch: number;
  light: number;
  painted: PaintedSea;
  patch: Patch | null;
}

/** How far apart the kept distances are. */
export const CELL = 2;
const EIGHTHS = 8;

export interface ShorePlan {
  width: number;
  height: number;
  unit: number;
  /** How much of the land shows, 0 to 1. */
  land: Float32Array;
  /** How sandy it is: land that was cut gets a beach. */
  rim: Float32Array;
  /** Pixels to the coast. */
  toCoast: Float32Array;
  /** How much of the picture's own fine lines stays in the water. */
  lines: Float32Array;
  /** Where something small stands in the open sea: a name, a ship. */
  signs: Float32Array;
  /** The painted sea without its fine lines: red, green and blue. */
  level: Float32Array[];
  /** 1 where the picture is seen whole. */
  seen: Float32Array;
  shore: Shore;
}

export function planShore(picture: Pixels, recipe: BlendRecipe, seed: number): ShorePlan {
  const { width, height } = picture;
  const mask = landMask(picture, recipe);
  const { unit, kind, inside } = mask;
  const n = width * height;
  settlePieces(mask);

  const cut = roughCoast(mask, recipe, seed);
  const land = shownLand(mask, cut);
  const rim = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === LAND) rim[i] = 0.55 * (1 - smooth(1.5 * unit, 8 * unit, cut[i]));
  }

  const unseen = new Uint8Array(n);
  const isLand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    unseen[i] = kind[i] === UNSEEN ? 1 : 0;
    isLand[i] = kind[i] === LAND ? 1 : 0;
  }
  const toUnseen = distanceTo(unseen, width, height);
  const toLand = distanceTo(isLand, width, height);
  const toSign = distanceTo(mask.notSea, width, height);

  const shown = new Uint8Array(n);
  for (let i = 0; i < n; i++) shown[i] = kind[i] === LAND && land[i] > 0.5 ? 1 : 0;
  // As far out as the water needs to get deep.
  const pad = Math.ceil(Math.max(0.03, recipe.fade) * 1000 * unit);
  const wide = width + 2 * pad;
  const high = height + 2 * pad;
  const { marks, box } = coasts(shown, kind, width, height, pad);
  const toCoastWide = box ? exactDistance(marks, wide, high) : null;
  const toCoast = new Float32Array(n).fill(FAR);
  if (toCoastWide) {
    for (let y = 0; y < height; y++) {
      const from = (y + pad) * wide + pad;
      toCoast.set(toCoastWide.subarray(from, from + width), y * width);
    }
  }

  const { level, standing } = seaLevel(picture, mask);
  const lines = new Float32Array(n);
  const signs = blur(standing, width, height, Math.max(1, 1.5 * unit));
  const seen = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    seen[i] = kind[i] === UNSEEN ? 0 : 1;
    // Nothing of the frame, and no hard end at the fog.
    const within = smooth(3 * unit, 16 * unit, inside[i]) * smooth(0, 6 * unit, toUnseen[i]);
    lines[i] = kind[i] === SEA ? within * (1 - smooth(3 * unit, 15 * unit, toCoast[i])) : 0;
    signs[i] = kind[i] === SEA ? within * Math.min(1, 4 * signs[i]) : 0;
  }

  const clean = (i: number) =>
    kind[i] === SEA &&
    toSign[i] > 6 * unit &&
    toLand[i] > 22 * unit &&
    inside[i] > 12 * unit &&
    toUnseen[i] > 3 * unit;
  const shore: Shore = {
    width: width / unit,
    height: height / unit,
    pixel: 1 / unit,
    far: toCoastWide && keepFar(toCoastWide, shown, { width, height, pad, unit }),
    box: box
      ? { x0: box.x0 / unit, y0: box.y0 / unit, x1: box.x1 / unit, y1: box.y1 / unit }
      : { x0: 0, y0: 0, x1: 0, y1: 0 },
    stretch: (DEEP_AT / 1000) * (1 / Math.max(0.03, recipe.fade)),
    light: recipe.glow / GLOW,
    painted: paintedSea(picture, mask, { toLand, toSign, toUnseen }),
    patch: cleanPatch(picture, clean, toLand),
  };
  return { width, height, unit, land, rim, toCoast, lines, signs, level, seen, shore };
}

/**
 * Where land ends when it runs up to the frame: above 0 it stays. Like engine 1's
 * coast (`coastLine`) with wider bays in it, as here no fading water hides
 * how straight a cut is. The rougher, the further inside, so no bay reaches the frame.
 */
function roughCoast({ width, height, unit, inside }: Mask, recipe: BlendRecipe, seed: number) {
  const { wide, fine } = edgeNoise(width, height, unit, seed);
  const { wide: bays } = edgeNoise(width, height, 2.6 * unit, seed ^ 0x2f6e2b1);
  const rough = recipe.coast * 2 * unit;
  return Float32Array.from(
    inside,
    (d, i) => d - rough * (14 + 6 * bays[i] + 6 * wide[i] + 3 * fine[i]),
  );
}

/**
 * Land that reaches the fog may be larger than what is seen of it, so it is land
 * however small. And a small hole in the land (a pond, a blue letter, a bend of a
 * river) stays as it is painted.
 */
function settlePieces(mask: Mask): void {
  const { width, height, unit, kind, notSea } = mask;
  const byFog = (i: number) => {
    const x = i % width;
    return (
      (x > 0 && kind[i - 1] === UNSEEN) ||
      (x < width - 1 && kind[i + 1] === UNSEEN) ||
      (i >= width && kind[i - width] === UNSEEN) ||
      (i + width < kind.length && kind[i + width] === UNSEEN)
    );
  };
  eachPiece(notSea, width, height, (piece) => {
    if (kind[piece[0]] === LAND) return;
    if (piece.some(byFog)) for (const i of piece) kind[i] = LAND;
  });
  const sea = new Uint8Array(kind.length);
  for (let i = 0; i < sea.length; i++) sea[i] = kind[i] === SEA ? 1 : 0;
  const atEdge = (i: number) => {
    const x = i % width;
    if (x === 0 || x === width - 1 || i < width || i + width >= kind.length) return true;
    return [i - 1, i + 1, i - width, i + width].some((j) => kind[j] === LEFT_OUT);
  };
  eachPiece(sea, width, height, (piece) => {
    if (piece.length > 400 * unit * unit || piece.some((i) => atEdge(i) || byFog(i))) return;
    for (const i of piece) kind[i] = LAND;
  });
}

/** The land with a soft edge. What isn't seen whole goes on as what is seen beside it. */
function shownLand({ width, height, unit, kind }: Mask, cut: Float32Array): Float32Array {
  const n = kind.length;
  const land = new Float32Array(n);
  const seen = new Float32Array(n);
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === UNSEEN) continue;
    known[i] = 1;
    seen[i] = 1;
    if (kind[i] === LAND) land[i] = 1;
  }
  const soft = blur(land, width, height, 1);
  const weight = blur(seen, width, height, 1);
  for (let i = 0; i < n; i++) {
    if (kind[i] === LEFT_OUT || kind[i] === UNSEEN) soft[i] = 0;
    else {
      const share = smooth(0.25, 0.75, soft[i] / weight[i]);
      soft[i] = share * smooth(-1.5 * unit, 1.5 * unit, cut[i]);
    }
  }
  // Nothing of it is seen whole: a picture that is clear all over, and it shows as it did.
  if (!spreadKnown(soft, known, width, height)) {
    for (let i = 0; i < n; i++) soft[i] = smooth(-1.5 * unit, 1.5 * unit, cut[i]);
  }
  return soft;
}

/** The land's outermost pixels, but not those the fog cuts off, on a canvas `pad` wider all round. */
function coasts(shown: Uint8Array, kind: Uint8Array, width: number, height: number, pad: number) {
  const wide = width + 2 * pad;
  const marks = new Uint8Array(wide * (height + 2 * pad));
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const ends = (i: number) => !shown[i] && kind[i] !== UNSEEN;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (!shown[i]) continue;
      const coast =
        x === 0 ||
        y === 0 ||
        x === width - 1 ||
        y === height - 1 ||
        ends(i - 1) ||
        ends(i + 1) ||
        ends(i - width) ||
        ends(i + width);
      if (!coast) continue;
      marks[(y + pad) * wide + x + pad] = 1;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
    }
  }
  return { marks, box: box.x0 < Infinity ? box : null };
}

/** The distances on a coarser grid, in whole eighths, so that they are small to keep. */
function keepFar(
  toCoast: Float32Array,
  shown: Uint8Array,
  { width, height, pad, unit }: { width: number; height: number; pad: number; unit: number },
): NonNullable<Shore["far"]> {
  const wide = width + 2 * pad;
  const high = height + 2 * pad;
  const cols = Math.floor(wide / unit / CELL);
  const rows = Math.floor(high / unit / CELL);
  const data = new Int16Array(cols * rows);
  for (let r = 0, i = 0; r < rows; r++) {
    const y = Math.min(high - 1, Math.floor((r + 0.5) * CELL * unit));
    for (let c = 0; c < cols; c++, i++) {
      const x = Math.min(wide - 1, Math.floor((c + 0.5) * CELL * unit));
      const px = x - pad;
      const py = y - pad;
      const onLand = px >= 0 && py >= 0 && px < width && py < height && shown[py * width + px];
      const v = Math.min(4000, toCoast[y * wide + x] / unit) * EIGHTHS;
      data[i] = Math.round(onLand ? -v : v);
    }
  }
  return { data, width: cols, height: rows, pad: pad / unit };
}

/** The distance kept for a spot of the picture, below 0 on its land; null beyond what is kept. */
export function farAt({ far }: Shore, x: number, y: number): number | null {
  if (!far) return null;
  const c = (x + far.pad) / CELL - 0.5;
  const r = (y + far.pad) / CELL - 0.5;
  if (c < 0 || r < 0 || c >= far.width - 1 || r >= far.height - 1) return null;
  const c0 = Math.floor(c);
  const r0 = Math.floor(r);
  const fc = c - c0;
  const fr = r - r0;
  const i = r0 * far.width + c0;
  const { data, width: w } = far;
  return (
    ((data[i] * (1 - fc) + data[i + 1] * fc) * (1 - fr) +
      (data[i + w] * (1 - fc) + data[i + w + 1] * fc) * fr) /
    EIGHTHS
  );
}

/**
 * The painted sea round each pixel, without its fine lines, its letters and all
 * that isn't sea; and what stands out from it, so that names in the sea stay.
 */
function seaLevel(picture: Pixels, mask: Mask) {
  const { width, height, unit, kind, notSea } = mask;
  const { data } = picture;
  const n = kind.length;
  const sea = new Float32Array(n);
  for (let i = 0; i < n; i++) sea[i] = kind[i] === SEA && !notSea[i] ? 1 : 0;
  const off = ([r, g, b]: Float32Array[], i: number) =>
    Math.max(
      Math.abs(data[i * 4] - r[i]),
      Math.abs(data[i * 4 + 1] - g[i]),
      Math.abs(data[i * 4 + 2] - b[i]),
    );
  // Once more without what stood out the first time: large letters lift their own water.
  const first = meanSea(picture, sea, width, height, unit);
  for (let i = 0; i < n; i++) if (sea[i] && off(first, i) > STANDS) sea[i] = 0;
  const level = meanSea(picture, sea, width, height, unit);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = kind[i] === SEA && off(level, i) > STANDS ? 1 : 0;
  const area = unit * unit;
  // Letters that touch are one piece here, so it is larger than a fleck of foam.
  const sign = new Uint8Array(n);
  eachPiece(notSea, width, height, (piece) => {
    if (piece.length >= 17 * area) for (const i of piece) sign[i] = 1;
  });
  const standing = new Float32Array(n);
  eachPiece(out, width, height, (piece) => {
    // Less is brushwork, unless it is part of a sign: the stroke of an I is ten pixels.
    if (piece.length < Math.max(4, 6 * area) && !piece.some((i) => sign[i])) return;
    for (const i of piece) standing[i] = 1;
  });
  return { level, standing };
}

/** So many levels from the water round it, a stroke is a letter and not brushwork. */
const STANDS = 34;

function meanSea(
  picture: Pixels,
  sea: Float32Array,
  width: number,
  height: number,
  unit: number,
): Float32Array[] {
  const n = sea.length;
  const near = blur(sea, width, height, 5 * unit);
  const wide = blur(sea, width, height, 20 * unit);
  return [0, 1, 2].map((c) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = picture.data[i * 4 + c] * sea[i];
    const soft = blur(a, width, height, 5 * unit);
    const softer = blur(a, width, height, 20 * unit);
    for (let i = 0; i < n; i++) {
      const weight = near[i] + 0.01 * wide[i];
      a[i] =
        weight > 1e-5 ? (soft[i] + 0.01 * softer[i]) / weight : seenColour(picture.data, i * 4, c);
    }
    return a;
  });
}

/** Only of a pixel that is seen whole: nothing from under fog may count, not even where it can't show. */
const seenColour = (data: Uint8Array, p: number, c: number) =>
  data[p + 3] === 255 ? data[p + c] : 0;

/** How the picture's own sea goes with its distance from the coast. */
function paintedSea(
  { data }: Pixels,
  { unit, kind, inside }: Mask,
  to: { toLand: Float32Array; toSign: Float32Array; toUnseen: Float32Array },
): PaintedSea {
  const steps = new Float64Array(STEPS * 4);
  const all = new Float64Array(4);
  const size = 1 / (unit * unit);
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] !== SEA || inside[i] < 18 * unit) continue;
    const land = to.toLand[i];
    // Letters, and the ink round them.
    if (to.toSign[i] < 5 * unit && land > to.toSign[i] + 1) continue;
    for (let c = 0; c < 3; c++) all[c] += data[i * 4 + c] * size;
    all[3] += size;
    // A coast may lie nearer, under the fog: this one's distance isn't known.
    if (to.toUnseen[i] < land) continue;
    const step = Math.min(STEPS - 1, Math.floor(land / unit)) * 4;
    for (let c = 0; c < 3; c++) steps[step + c] += data[i * 4 + c] * size;
    steps[step + 3] += size;
  }
  return { steps, all };
}
