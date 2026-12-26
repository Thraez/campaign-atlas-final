/**
 * Stage: engine 2 of the sea (ADR-0009), between its pure steps and the build.
 * The build and the editor's preview both come through here, so they show the
 * same.
 *
 * A picture's water depends on the other pictures of its map: they share one
 * scale of colours and one grain, and their coasts add up. So a map is worked
 * out in two rounds, first every picture's coast (`shoreOf`), then the pictures
 * (`Surroundings`). All of it is made from what one campaign gets, after the fog.
 */
import crypto from "node:crypto";
import type { MapDocument, MapLayer } from "../../../src/atlas/content/schema";
import { GRAIN_SIDE, grainPicture, grainTile, type Patch } from "../ocean/grain";
import type { Pixels } from "../ocean/grid";
import { paintShore, type Surroundings } from "../ocean/paintShore";
import { after, backwards, reachOf, toCanvas, unitOf, type PlacedShore } from "../ocean/placed";
import type { BlendRecipe, Rgb } from "../ocean/recipe";
import { planShore, type Shore } from "../ocean/shore";
import { makeWater, type Water } from "../ocean/water";
import type { Parts } from "./keptResults";

/** The water of one map: its colours and its grain. */
export interface MapWater {
  water: Water;
  grain: Float32Array;
  /** One pixel of the grain, on the map. */
  grainPixel: number;
  /** Of all numbers above: part of the key of what is made with them. */
  key: string;
}

type Shores = ReadonlyMap<MapLayer, Shore>;

/** A layer's picture at its place on the map. */
export function placeShore(shore: Shore, l: MapLayer, dx = 0): PlacedShore {
  return {
    shore,
    corners: [
      [l.x + dx, l.y],
      [l.x + dx + l.width, l.y],
      [l.x + dx, l.y + l.height],
    ],
  };
}

/** A layer that is drawn clear has no coast to show. */
const shows = (l: MapLayer) => l.opacity !== 0;

/** Where a map that goes round shows its pictures too: at each side of it. */
export const sidesOf = (map: Pick<MapDocument, "width" | "wrapX">) =>
  map.wrapX ? [-map.width, 0, map.width] : [0];

export function mapWater(layers: readonly MapLayer[], shores: Shores, amount: number): MapWater {
  const all = layers.flatMap((l) => {
    const shore = shores.get(l);
    return shore && shows(l) ? [placeShore(shore, l)] : [];
  });
  const water = makeWater(all.map((p) => p.shore.painted));
  const { patch, pixel } = bestPatch(all);
  const grain = tileOf(patch, amount);
  const key = hashOf(water.scale, Float64Array.from(water.deep), grain);
  return { water, grain, grainPixel: pixel, key };
}

/**
 * The grain lies this much larger than it is painted, or it is gone as soon as
 * a whole map is on the screen.
 */
const GRAIN_ZOOM = 1.25;

/** A piece this large holds enough of the brushwork. */
const GOOD_SIDE = 128;

/** The clean piece of sea that lies largest, for a grain nobody needs to zoom in for; and how large its pixels lie. */
function bestPatch(placed: readonly PlacedShore[]): { patch: Patch | null; pixel: number } {
  let best: Patch | null = null;
  let pixel = 0;
  for (const p of placed) {
    const { patch, far } = p.shore;
    if (!patch && !far) continue;
    const size = unitOf(toCanvas(p)) * p.shore.pixel * GRAIN_ZOOM;
    const [side, most] = [patch, best].map((p) => Math.min(GOOD_SIDE, p?.side ?? 0));
    if (side < most || (side === most && size <= pixel)) continue;
    best = patch;
    pixel = size;
  }
  return { patch: best, pixel };
}

/** The last tile made: a map, its pictures and its canvas mostly ask for the same one. */
let last: { patch: Patch | null; amount: number; tile: Float32Array } | null = null;
function tileOf(patch: Patch | null, amount: number): Float32Array {
  if (last?.patch !== patch || last.amount !== amount) {
    last = { patch, amount, tile: grainTile(patch, amount) };
  }
  return last.tile;
}

/** What one picture needs of its map, and the key of it. */
export function surroundings(
  map: Pick<MapDocument, "layers" | "width" | "wrapX">,
  layer: MapLayer,
  shores: Shores,
  { water, grain, grainPixel, key }: MapWater,
): { round: Surroundings; key: unknown[] } {
  const own = placeShore(shores.get(layer)!, layer);
  // Without any grain of the map there is no coast to paint either.
  const step = grainPixel > 0 ? (unitOf(toCanvas(own)) * own.shore.pixel) / grainPixel : 1;
  const grainStep = Math.round(step * 1e4) / 1e4;
  const back = backwards(toCanvas(own));
  const beside: PlacedShore[] = [];
  const near: unknown[] = [];
  for (const dx of sidesOf(map)) {
    for (const l of map.layers) {
      const shore = shores.get(l);
      if (!shore || !shows(l) || (l === layer && dx === 0)) continue;
      const p = placeShore(shore, l, dx);
      const r = reachOf(p);
      if (!r || r.x1 <= layer.x || r.x0 >= layer.x + layer.width) continue;
      if (r.y1 <= layer.y || r.y0 >= layer.y + layer.height) continue;
      beside.push(p);
      // Seen from the picture itself: moving both of them together makes nothing anew.
      const move = after(toCanvas(p), back).map((v) => Math.round(v * 1e4) / 1e4);
      const { far, stretch, light } = shore;
      near.push([hashOf(far!.data), far!.width, far!.pad, stretch, light, move]);
    }
  }
  return { round: { water, grain, grainStep, own, beside }, key: [key, grainStep, near] };
}

/** Paints `whole` from the same picture at the steps' size. */
export function paintSoft(
  whole: Pixels,
  small: Pixels,
  recipe: BlendRecipe,
  seed: number,
  round: Surroundings,
): void {
  paintShore(whole, planShore(small, recipe, seed), round);
}

/** The grain for a canvas with these pictures: how large it lies there, and its picture. */
export function canvasGrain(placed: readonly PlacedShore[], over: Rgb, amount: number) {
  const { patch, pixel } = bestPatch(placed);
  return {
    picture: grainPicture(tileOf(patch, amount), over),
    size: pixel * GRAIN_SIDE,
  };
}

/** A shore as parts to keep, and back. */
export function shoreParts({ far, patch, painted, ...rest }: Shore): Parts {
  const head = {
    ...rest,
    far: far && { width: far.width, height: far.height, pad: far.pad },
    patch: patch && patch.side,
    painted: { steps: [...painted.steps], all: [...painted.all] },
  };
  return {
    head: Buffer.from(JSON.stringify(head)),
    far: far ? bytesOf(far.data) : Buffer.alloc(0),
    patch: patch ? bytesOf(patch.data) : Buffer.alloc(0),
  };
}

export function shoreFrom(parts: Parts): Shore {
  const { far, patch, painted, ...rest } = JSON.parse(parts.head.toString());
  return {
    ...rest,
    far: far && { ...far, data: numbersOf(parts.far) },
    patch: patch && { side: patch, data: numbersOf(parts.patch) },
    painted: { steps: Float64Array.from(painted.steps), all: Float64Array.from(painted.all) },
  };
}

type Numbers = Int16Array | Float32Array | Float64Array;
const bytesOf = (a: Numbers) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
/** A copy: the kept bytes may lie at an odd place. */
const numbersOf = (b: Buffer) => new Int16Array(Uint8Array.from(b).buffer);

function hashOf(...all: Numbers[]): string {
  const h = crypto.createHash("sha256");
  for (const a of all) h.update(bytesOf(a));
  return h.digest("hex");
}
