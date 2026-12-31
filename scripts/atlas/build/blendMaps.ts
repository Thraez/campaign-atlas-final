/**
 * Stage: maps that blend into one sea (R-122, ADR-0009). A picture with a
 * `blend` recipe ships blended, and each canvas that shows blended pictures
 * (the ocean, and each such map) gets one small picture of the sea's colour.
 *
 * PLAYER SAFETY. All of it is made from what this campaign gets and nothing
 * else: `picture` is called on the bytes that would have shipped, after the
 * fog is painted out, and `tint` only sees maps that ship. The hash that seeds
 * the coast is of those bytes too. So a hidden map, or land under fog, can't
 * show in a coast line, a light or a colour, and there is nothing here that
 * needs to know what is hidden.
 *
 * Engine 2 (`softMaps.ts`) looks at the pictures of a map together, and still at
 * nothing but what ships to this campaign.
 *
 * With `into: land` only the picture's edge fades, into the map it lies in. It
 * gives the sea nothing.
 *
 * The recipe stays here: players get `blended: true` on the layer.
 */
import crypto from "node:crypto";
import sharp from "sharp";
import {
  BLENDED_FOG_PNG_OPTIONS,
  BLENDED_MAP_NAME,
  BLENDED_MAP_WEBP_OPTIONS,
  SEA_GRAIN_NAME,
  SEA_TINT_NAME,
  WEBP_MAX_SIDE,
} from "../../../src/atlas/assets/imageEncoding";
import type { AtlasModel } from "../../../src/atlas/content/atlasModel";
import type {
  FogOverlay,
  MapDocument,
  MapLayer,
  OceanPlacement,
  Point,
  SeaTint,
} from "../../../src/atlas/content/schema";
import type { BlendV2 } from "../../../src/atlas/content/schemaV2";
import { mapToOcean } from "../../../src/atlas/ocean/mapTree";
import { applyBlend, planBlend, WORK_SIDE } from "../ocean/blendPicture";
import { GRAIN_SIDE, grainPicture, grainTile } from "../ocean/grain";
import type { Pixels } from "../ocean/grid";
import { fadingGround, landEdge, type FadingMap } from "../ocean/landEdge";
import type { PlacedShore } from "../ocean/placed";
import {
  blendRecipe,
  hexRgb,
  landRecipe,
  type BlendRecipe,
  type LandRecipe,
  rgbHex,
  seaRecipe,
  type Rgb,
  type SeaRecipe,
} from "../ocean/recipe";
import { seaTint, type PlacedSea, type SeaSample, type Tint } from "../ocean/seaTint";
import { paintShore } from "../ocean/paintShore";
import { planShore, type Shore, type ShorePlan } from "../ocean/shore";
import { softSea, type SeaShore } from "../ocean/softSea";
import { sharedDeep } from "../ocean/water";
import type { KeptResults, Parts } from "./keptResults";
import { makeSmallCopy, SMALL_COPY_KEY } from "./smallMap";
import {
  canvasKey,
  mapWater,
  shoreFrom,
  shoreParts,
  sidesOf,
  surroundings,
  type MapWater,
} from "./softMaps";

const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

/** A canvas's sea: its base colour, and the tint over it if any map has sea to give. */
export interface CanvasSea {
  color: string;
  /** The DM chose no colour. */
  colorFromMaps?: true;
  tint?: SeaTint;
}

/** What a blended picture gives the sea: engine 1 its colours, engine 2 its coasts. */
export type Gives = { sea: SeaSample } | { shore: Shore };

/** A map with the coasts of those of its pictures that engine 2 blends. */
export interface OnMap {
  map: MapDocument;
  shores: ReadonlyMap<MapLayer, Shore>;
}

/** A blended picture; without `gives` it fades into land and has nothing for the sea. */
export interface Blended {
  bytes: Buffer;
  name: string;
  gives?: Gives;
}

export const isSoft = (blend: BlendV2) => !landRecipe(blend) && blendRecipe(blend).engine !== 1;

/**
 * The colour the old editor wrote on every map. It is nobody's choice, so in
 * engine 2 such a map has the ocean's sea, and nothing jumps on the way in.
 */
const WRITTEN_DEFAULT = "#18313f";

export class MapBlender {
  /** The sea of each blended layer, by the layer as it ships. */
  private seas = new Map<MapLayer, SeaSample>();
  private shores = new Map<MapLayer, Shore>();
  /** The water of each map, by what it is made of. */
  private waters = new WeakMap<ReadonlyMap<MapLayer, Shore>, Map<MapDocument, MapWater>>();
  private recipes = new Map<string, BlendV2>();
  private sea: SeaRecipe;
  /** How large the ocean is. */
  private size?: { width: number; height: number };
  /** The last picture's steps: both rounds need them, and they take a second. Only the last, for the room. */
  private planned: { key: string; plan: ShorePlan } | null = null;

  constructor(
    model: Pick<AtlasModel, "worlds" | "ocean">,
    private kept: KeptResults,
  ) {
    this.sea = seaRecipe(model.ocean ?? {});
    if (model.ocean?.width && model.ocean.height) this.size = model.ocean;
    for (const w of model.worlds)
      for (const m of w.maps)
        for (const l of m.layers) if (l.blend) this.recipes.set(this.key(m.id, l.id), l.blend);
  }

  private key = (map: string, layer: string) => JSON.stringify([map, layer]);

  recipeOf(map: string, layer: string): BlendV2 | undefined {
    return this.recipes.get(this.key(map, layer));
  }

  private async plan(shipped: Buffer, hash: string, recipe: BlendRecipe): Promise<ShorePlan> {
    const key = JSON.stringify([hash, recipe]);
    if (this.planned?.key !== key) {
      const plan = planShore(await pixelsOf(shipped, WORK_SIDE), recipe, seedOf(hash));
      this.planned = { key, plan };
    }
    return this.planned.plan;
  }

  /** Engine 2, first round: the coasts of `shipped`. Throws when it can't be blended. */
  async shore(shipped: Buffer, blend: BlendV2, fogged: boolean): Promise<Shore> {
    const recipe = blendRecipe(blend);
    const hash = sha256(shipped);
    if (!fogged) {
      const { width: w = 0, height: h = 0 } = await sharp(shipped).metadata();
      refuseTooLarge(w, h);
    }
    const parts = await this.kept.get(["shore 4", hash, recipe], async () =>
      shoreParts((await this.plan(shipped, hash, recipe)).shore),
    );
    return shoreFrom(parts);
  }

  private waterOf({ map, shores }: OnMap): MapWater {
    let of = this.waters.get(shores);
    if (!of) this.waters.set(shores, (of = new Map()));
    let made = of.get(map);
    if (!made) of.set(map, (made = mapWater(map.layers, shores)));
    return made;
  }

  /** Engine 2, second round: what the picture of `layer` is painted with. */
  roundOf(on: OnMap, layer: MapLayer) {
    return surroundings(on.map, layer, on.shores, this.waterOf(on));
  }

  private async soft(
    shipped: Buffer,
    blend: BlendV2,
    fogged: boolean,
    layer: MapLayer,
    on: OnMap,
  ): Promise<Blended> {
    const recipe = blendRecipe(blend);
    const hash = sha256(shipped);
    const options = fogged ? BLENDED_FOG_PNG_OPTIONS : BLENDED_MAP_WEBP_OPTIONS;
    const { round, key } = this.roundOf(on, layer);
    const parts = await this.kept.get(["soft 4", hash, recipe, fogged, options, key], async () => {
      const whole = await pixelsOf(shipped);
      paintShore(whole, await this.plan(shipped, hash, recipe), round);
      return { bytes: await blendedBytes(whole, fogged) };
    });
    return {
      bytes: parts.bytes,
      name: fogged ? ".fog.png" : BLENDED_MAP_NAME,
      gives: { shore: on.shores.get(layer)! },
    };
  }

  /** `shipped` with its edge faded into the map round it. Null when it blends into the sea. */
  private async faded(
    shipped: Buffer,
    blend: BlendV2,
    fogged: boolean,
    layer: MapLayer,
    map: MapDocument,
  ): Promise<Blended | null> {
    const recipe = landRecipe(blend);
    if (!recipe) return null;
    const hash = sha256(shipped);
    const options = fogged ? BLENDED_FOG_PNG_OPTIONS : BLENDED_MAP_WEBP_OPTIONS;
    const ground = fadingGround(map, layer);
    const key = ["land 2", hash, recipe, ground, map.id, fogged, options];
    const { bytes } = await this.kept.get(key, async () => {
      const { width: w = 0, height: h = 0 } = await sharp(shipped).metadata();
      if (!fogged) refuseTooLarge(w, h);
      const whole = await pixelsOf(shipped);
      fadeEdge(whole, recipe, map, layer);
      return { bytes: await blendedBytes(whole, fogged) };
    });
    return { bytes, name: fogged ? ".fog.png" : BLENDED_MAP_NAME };
  }

  /**
   * `shipped` blended. A fogged one stays a PNG named as every fogged picture
   * is: the fog scan reads those, and takes no other. Throws when it can't.
   * `layer` and `on` are for engine 2, which needs the pictures beside it.
   */
  async picture(
    shipped: Buffer,
    blend: BlendV2,
    fogged: boolean,
    layer: MapLayer,
    on: OnMap,
  ): Promise<Blended> {
    const faded = await this.faded(shipped, blend, fogged, layer, on.map);
    if (faded) return faded;
    if (isSoft(blend)) return this.soft(shipped, blend, fogged, layer, on);
    const recipe = blendRecipe(blend);
    const hash = sha256(shipped);
    const options = fogged ? BLENDED_FOG_PNG_OPTIONS : BLENDED_MAP_WEBP_OPTIONS;
    const parts = await this.kept.get(["picture", hash, recipe, fogged, options], async () => {
      const { width: w = 0, height: h = 0 } = await sharp(shipped).metadata();
      if (!fogged) refuseTooLarge(w, h);
      const plan = planBlend(await pixelsOf(shipped, WORK_SIDE), recipe, seedOf(hash));
      const whole = await pixelsOf(shipped);
      applyBlend(whole, plan);
      const bytes = await blendedBytes(whole, fogged);
      const { width, height, data } = plan.sea;
      return {
        bytes,
        size: Buffer.from(JSON.stringify([width, height])),
        sea: Buffer.from(data),
      };
    });
    const [width, height] = JSON.parse(parts.size.toString()) as [number, number];
    return {
      bytes: parts.bytes,
      name: fogged ? ".fog.png" : BLENDED_MAP_NAME,
      gives: { sea: { data: parts.sea, width, height } },
    };
  }

  /**
   * The small copy (R-91) of a blended picture, kept like the picture. When it
   * can't be made there is none in this build, and the next one tries again.
   */
  async small(
    blended: Buffer,
    side: number,
    fogged?: { fog: FogOverlay; map: MapDocument; layer: MapLayer },
  ): Promise<Buffer | null> {
    const under = fogged && {
      fog: fogged.fog,
      map: [fogged.map.width, fogged.map.height],
      layer: [fogged.layer.x, fogged.layer.y, fogged.layer.width, fogged.layer.height],
    };
    const from = ["small", ...SMALL_COPY_KEY, side, sha256(blended), under ?? null];
    try {
      const parts = await this.kept.get(from, async () => {
        const small = await makeSmallCopy(blended, side, fogged);
        return small ? { small } : ({} as Record<string, Buffer>);
      });
      return parts.small ?? null;
    } catch {
      return null;
    }
  }

  /** Remembers what a layer that ships blended gives the sea. */
  ships(layer: MapLayer, gives: Gives): void {
    if ("sea" in gives) this.seas.set(layer, gives.sea);
    else this.shores.set(layer, gives.shore);
  }

  /** The sea of a map's own view; null when none of its pictures is blended. */
  async mapSea(map: MapDocument, put: (bytes: Buffer, name: string) => string) {
    // A map that goes round shows its pictures at each side of it too, and their sea with them.
    const sides = sidesOf(map);
    const placed = sides.flatMap((dx) => this.placed(map, ([x, y]) => [x + dx, y]));
    const soft = sides.flatMap((dx) => this.placedSoft(map, ([x, y]) => [x + dx, y]));
    if (soft.length > 0) {
      const own = map.oceanColor?.toLowerCase() === WRITTEN_DEFAULT ? null : hexRgb(map.oceanColor);
      const sea = await this.softCanvas(soft, placed, own ?? this.sea.color, map, put);
      if (sea) return sea;
    }
    const sea = await this.canvas(placed, put);
    // The map's own colour wins.
    return sea && { ...sea, color: map.oceanColor ?? sea.color };
  }

  /** The sea of the ocean, from the maps on it that ship. */
  async oceanSea(
    maps: readonly MapDocument[],
    onOcean: readonly OceanPlacement[],
    put: (bytes: Buffer, name: string) => string,
  ): Promise<CanvasSea | null> {
    const placed = onOcean.flatMap((p) => {
      const map = maps.find((m) => m.id === p.map);
      return map ? this.placed(map, (at) => mapToOcean(p, map, at)) : [];
    });
    const soft = onOcean.flatMap((p) => {
      const map = maps.find((m) => m.id === p.map);
      return map ? this.placedSoft(map, (at) => mapToOcean(p, map, at)) : [];
    });
    const sea =
      (soft.length > 0 && (await this.softCanvas(soft, placed, this.sea.color, this.size, put))) ||
      (await this.canvas(placed, put));
    // A colour the DM chose is the ocean's with or without a blended map.
    if (this.sea.color) return sea ?? { color: rgbHex(this.sea.color) };
    return sea && { ...sea, colorFromMaps: true };
  }

  private placed(map: MapDocument, on: (at: Point) => Point): PlacedSea[] {
    return (map.layers ?? []).flatMap((l) => {
      const sea = this.seas.get(l);
      if (!sea) return [];
      const corners: PlacedSea["corners"] = [
        on([l.x, l.y]),
        on([l.x + l.width, l.y]),
        on([l.x, l.y + l.height]),
      ];
      return [{ sea, corners }];
    });
  }

  /** The pictures of a map that engine 2 blends and that show some sea or coast, each with its map's water. */
  private placedSoft(map: MapDocument, on: (at: Point) => Point): SeaShore[] {
    const layers = (map.layers ?? []).filter((l) => this.shores.has(l) && l.opacity !== 0);
    const giving = layers.filter((l) => {
      const { far, painted } = this.shores.get(l)!;
      return far !== null || painted.all[3] > 0;
    });
    if (giving.length === 0) return [];
    const waters = this.waterOf({ map, shores: this.shores });
    return giving.map((l) => ({
      shore: this.shores.get(l)!,
      water: waters.get(l)!,
      corners: [
        on([l.x, l.y]),
        on([l.x + l.width, l.y]),
        on([l.x, l.y + l.height]),
      ] as PlacedShore["corners"],
    }));
  }

  /** The sea of a canvas with pictures of engine 2; `beside` are those of engine 1 on it. */
  private async softCanvas(
    soft: SeaShore[],
    beside: PlacedSea[],
    chosen: Rgb | null,
    canvas: { width: number; height: number } | undefined,
    put: (bytes: Buffer, name: string) => string,
  ): Promise<CanvasSea> {
    // Whole numbers, as the page has its colour: the sea's picture ends in exactly this.
    const deep = chosen ?? hexRgb(rgbHex(meanDeep(soft)))!;
    const color = rgbHex(deep);
    const under = seaTint(beside, { ...this.sea, color: deep });
    const options = BLENDED_MAP_WEBP_OPTIONS;
    // Kept like the pictures: most changes leave most seas as they are (R-123). Another way to
    // paint a sea or its grain needs another number here.
    const key = ["soft sea 1", options, canvasKey(soft, deep, under?.picture, canvas)];
    const kept = await this.kept.get(key, async (): Promise<Parts> => {
      const made = softSea(soft, deep, under?.picture, canvas);
      if (!made) return {};
      const { x, y, w, h } = made;
      return {
        bytes: await imageOf(made).webp(options).toBuffer(),
        place: Buffer.from(JSON.stringify([x, y, w, h])),
      };
    });
    // No coast shows. The sea of engine 1's pictures still flows out, over the same colour.
    if (!kept.bytes) return under ? this.tinted(under, put) : { color };
    const [x, y, w, h] = JSON.parse(kept.place.toString()) as number[];
    const round = (n: number) => Math.round(n * 100) / 100;
    const src = put(kept.bytes, SEA_TINT_NAME);
    const middle = middleOf(soft, deep);
    const grain = await this.kept.get(["grain 1", options, this.sea.grain, middle], async () => ({
      bytes: await imageOf(grainPicture(grainTile(this.sea.grain), middle))
        .webp(options)
        .toBuffer(),
    }));
    return {
      color,
      tint: {
        src,
        x: round(x),
        y: round(y),
        width: round(w),
        height: round(h),
        grain: { src: put(grain.bytes, SEA_GRAIN_NAME), size: GRAIN_SIDE },
      },
    };
  }

  private async canvas(
    placed: PlacedSea[],
    put: (bytes: Buffer, name: string) => string,
  ): Promise<CanvasSea | null> {
    const made = seaTint(placed, this.sea);
    return made && this.tinted(made, put);
  }

  private async tinted(
    made: Tint,
    put: (bytes: Buffer, name: string) => string,
  ): Promise<CanvasSea> {
    const color = rgbHex(made.color);
    if (!made.picture) return { color };
    const { x, y, w, h } = made.picture;
    const bytes = await imageOf(made.picture).webp(BLENDED_MAP_WEBP_OPTIONS).toBuffer();
    const round = (n: number) => Math.round(n * 100) / 100;
    const src = put(bytes, SEA_TINT_NAME);
    return { color, tint: { src, x: round(x), y: round(y), width: round(w), height: round(h) } };
  }
}

/** The deep of the maps on a canvas, by how much sea each shows there. */
function meanDeep(soft: SeaShore[]): Rgb {
  const seas = soft.map(({ shore, water, corners }) => {
    const [o, r, d] = corners;
    const area = Math.abs((r[0] - o[0]) * (d[1] - o[1]) - (r[1] - o[1]) * (d[0] - o[0]));
    const weight = ((shore.painted.all[3] + 1) * area) / (shore.width * shore.height);
    return { deep: water.deep, weight };
  });
  return sharedDeep(seas);
}

/** The grain lies over all of the seas: its strength is made for the middle of them. */
function middleOf(soft: SeaShore[], deep: Rgb): Rgb {
  const all = [...new Set(soft.map((s) => s.water.deep))];
  const mean = (c: number) => all.reduce((sum, d) => sum + d[c], 0) / all.length;
  return [0, 1, 2].map((c) => Math.max(deep[c], (mean(c) + deep[c]) / 2)) as unknown as Rgb;
}

const blendedBytes = (whole: Pixels, fogged: boolean) =>
  fogged
    ? imageOf(whole).png(BLENDED_FOG_PNG_OPTIONS).toBuffer()
    : imageOf(whole).webp(BLENDED_MAP_WEBP_OPTIONS).toBuffer();

/** Throws when a picture without fog is larger than it can ship blended. */
export function refuseTooLarge(width: number, height: number): void {
  if (Math.max(width, height) <= WEBP_MAX_SIDE) return;
  throw new Error(
    `it is ${width} x ${height} pixels, and a blended picture can be ${WEBP_MAX_SIDE} on a side at most`,
  );
}

/**
 * `into: land`: fades the edge of a picture's own pixels, in place. The unevenness comes from the
 * map's id, which ships with it, so all pictures of a map have the same.
 */
export function fadeEdge(
  whole: Pixels,
  recipe: LandRecipe,
  map: FadingMap & Pick<MapDocument, "id">,
  layer: FadingMap["layers"][number],
): void {
  const by = Math.min(1, WORK_SIDE / Math.max(whole.width, whole.height));
  const [width, height] = [whole.width, whole.height].map((v) => Math.max(1, Math.round(v * by)));
  const seed = seedOf(sha256(Buffer.from(map.id)));
  applyBlend(whole, landEdge(width, height, recipe, fadingGround(map, layer), seed));
}

/** The number a picture's coast is made with, from the hash (hex) of its bytes. */
export const seedOf = (hash: string) => parseInt(hash.slice(0, 8), 16);

/** A picture's RGBA, at most `side` long. */
export async function pixelsOf(bytes: Buffer, side?: number): Promise<Pixels> {
  let image = sharp(bytes).toColourspace("srgb").ensureAlpha();
  if (side) image = image.resize(side, side, { fit: "inside", withoutEnlargement: true });
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export const imageOf = ({ data, width, height }: Pixels) =>
  sharp(data, { raw: { width, height, channels: 4 } });
