/**
 * The settings of one sea (ADR-0009), with every default filled in. The schema
 * (`BlendV2`, `OceanV2`) says what may be written; here is what is meant when
 * it isn't.
 *
 * ENGINE is part of the key of every kept result. A change that alters how a
 * map looks is a new engine beside the old one, never a change to it: a recipe
 * names the engine it was made for.
 */
import type { BlendV2, OceanV2 } from "../../../src/atlas/content/schemaV2";

export const ENGINE = 1;

export type BlendRecipe = Required<Omit<BlendV2, "land">> & {
  /** How much bluer than red a pixel must be to count as sea. */
  land: number;
};

/** What `land: auto` means: found on six painted maps, dark and light. */
const LAND_AUTO = 9;

export function blendRecipe(b: BlendV2): BlendRecipe {
  return {
    engine: b.engine ?? ENGINE,
    trim: b.trim ?? 0.05,
    leaveOut: b.leaveOut ?? [],
    fade: b.fade ?? 0.07,
    coast: b.coast ?? 0.5,
    glow: b.glow ?? 0.6,
    land: b.land === undefined || b.land === "auto" ? LAND_AUTO : b.land,
  };
}

export type Rgb = readonly [number, number, number];

export interface SeaRecipe {
  /** The sea far from every map; null takes it from the maps. */
  color: Rgb | null;
  reach: number;
}

export function seaRecipe(o: Pick<OceanV2, "color" | "reach">): SeaRecipe {
  return { color: hexRgb(o.color), reach: o.reach ?? 0.5 };
}

/** `#18313f` as numbers; null for anything else (`auto`, or nothing written). */
export function hexRgb(hex: string | undefined): Rgb | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m && [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export const rgbHex = (c: Rgb): string =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
