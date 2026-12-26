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
 * The recipe stays here: players get `blended: true` on the layer.
 */
import crypto from "node:crypto";
import sharp from "sharp";
import {
  BLENDED_FOG_PNG_OPTIONS,
  BLENDED_MAP_NAME,
  BLENDED_MAP_WEBP_OPTIONS,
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
import type { Pixels } from "../ocean/grid";
import { blendRecipe, rgbHex, seaRecipe, type SeaRecipe } from "../ocean/recipe";
import { seaTint, type PlacedSea, type SeaSample } from "../ocean/seaTint";
import type { KeptResults } from "./keptResults";
import { makeSmallCopy, SMALL_COPY_KEY } from "./smallMap";

const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

/** A canvas's sea: its base colour, and the tint over it if any map has sea to give. */
export interface CanvasSea {
  color: string;
  /** The DM chose no colour. */
  colorFromMaps?: true;
  tint?: SeaTint;
}

export class MapBlender {
  /** The sea of each blended layer, by the layer as it ships. */
  private seas = new Map<MapLayer, SeaSample>();
  private recipes = new Map<string, BlendV2>();
  private sea: SeaRecipe;

  constructor(
    model: Pick<AtlasModel, "worlds" | "ocean">,
    private kept: KeptResults,
  ) {
    this.sea = seaRecipe(model.ocean ?? {});
    for (const w of model.worlds)
      for (const m of w.maps)
        for (const l of m.layers) if (l.blend) this.recipes.set(this.key(m.id, l.id), l.blend);
  }

  private key = (map: string, layer: string) => JSON.stringify([map, layer]);

  recipeOf(map: string, layer: string): BlendV2 | undefined {
    return this.recipes.get(this.key(map, layer));
  }

  /**
   * `shipped` blended. A fogged one stays a PNG named as every fogged picture
   * is: the fog scan reads those, and takes no other. Throws when it can't.
   */
  async picture(
    shipped: Buffer,
    blend: BlendV2,
    fogged: boolean,
  ): Promise<{ bytes: Buffer; name: string; sea: SeaSample }> {
    const recipe = blendRecipe(blend);
    const hash = sha256(shipped);
    const options = fogged ? BLENDED_FOG_PNG_OPTIONS : BLENDED_MAP_WEBP_OPTIONS;
    const parts = await this.kept.get(["picture", hash, recipe, fogged, options], async () => {
      const { width: w = 0, height: h = 0 } = await sharp(shipped).metadata();
      if (!fogged) refuseTooLarge(w, h);
      const plan = planBlend(await pixelsOf(shipped, WORK_SIDE), recipe, seedOf(hash));
      const whole = await pixelsOf(shipped);
      applyBlend(whole, plan);
      const image = imageOf(whole);
      const bytes = fogged
        ? await image.png(BLENDED_FOG_PNG_OPTIONS).toBuffer()
        : await image.webp(BLENDED_MAP_WEBP_OPTIONS).toBuffer();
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
      sea: { data: parts.sea, width, height },
    };
  }

  /**
   * The small copy (R-91) of a blended picture, kept like the picture. When it
   * can't be made there is none in this build, and the next one tries again.
   */
  async small(
    blended: Buffer,
    fogged?: { fog: FogOverlay; map: MapDocument; layer: MapLayer },
  ): Promise<Buffer | null> {
    const under = fogged && {
      fog: fogged.fog,
      map: [fogged.map.width, fogged.map.height],
      layer: [fogged.layer.x, fogged.layer.y, fogged.layer.width, fogged.layer.height],
    };
    const from = ["small", ...SMALL_COPY_KEY, sha256(blended), under ?? null];
    try {
      const parts = await this.kept.get(from, async () => {
        const small = await makeSmallCopy(blended, fogged);
        return small ? { small } : ({} as Record<string, Buffer>);
      });
      return parts.small ?? null;
    } catch {
      return null;
    }
  }

  /** Remembers the sea of a layer that ships blended, for the tints. */
  ships(layer: MapLayer, sea: SeaSample): void {
    this.seas.set(layer, sea);
  }

  /** The sea of a map's own view; null when none of its pictures is blended. */
  async mapSea(map: MapDocument, put: (bytes: Buffer, name: string) => string) {
    // A map that goes round shows its pictures at each side of it too, and their sea with them.
    const sides = map.wrapX ? [-map.width, 0, map.width] : [0];
    const placed = sides.flatMap((dx) => this.placed(map, ([x, y]) => [x + dx, y]));
    return this.canvas(placed, put);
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
    const sea = await this.canvas(placed, put);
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

  private async canvas(
    placed: PlacedSea[],
    put: (bytes: Buffer, name: string) => string,
  ): Promise<CanvasSea | null> {
    const made = seaTint(placed, this.sea);
    if (!made) return null;
    const color = rgbHex(made.color);
    if (!made.picture) return { color };
    const { x, y, w, h } = made.picture;
    const bytes = await imageOf(made.picture).webp(BLENDED_MAP_WEBP_OPTIONS).toBuffer();
    const round = (n: number) => Math.round(n * 100) / 100;
    const src = put(bytes, SEA_TINT_NAME);
    return { color, tint: { src, x: round(x), y: round(y), width: round(w), height: round(h) } };
  }
}

/** Throws when a picture without fog is larger than it can ship blended. */
export function refuseTooLarge(width: number, height: number): void {
  if (Math.max(width, height) <= WEBP_MAX_SIDE) return;
  throw new Error(
    `it is ${width} x ${height} pixels, and a blended picture can be ${WEBP_MAX_SIDE} on a side at most`,
  );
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
