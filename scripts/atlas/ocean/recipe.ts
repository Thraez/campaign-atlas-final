/**
 * The settings of one sea (ADR-0009), with every default filled in. The schema
 * (`BlendV2`, `OceanV2`) says what may be written; here is what is meant when
 * it isn't.
 *
 * ENGINE is part of the key of every kept result. A change that alters how a
 * map looks is a new engine beside the old one, never a change to it: a recipe
 * names the engine it was made for.
 *
 * Engine 1 keeps the picture's own sea and fades it at the edge. Engine 2 keeps
 * the land only and paints the water anew: one even way from the shore's
 * colours down to the deep (`shore.ts`, `water.ts`, `softSea.ts`).
 */
import type { Point } from "../../../src/atlas/content/schema";
import type { BlendV2, OceanV2 } from "../../../src/atlas/content/schemaV2";

/** The engine of a new recipe, and of one that names none. */
export const ENGINE = 2;
/** Engine 2: how far from the coast the water is as deep as it gets, as a part of the longest side. */
export const FADE = 0.33;
/** The usual light. In engine 2 it leaves the shore's colours as they are painted. */
export const GLOW = 0.6;

export type BlendRecipe = Required<Omit<BlendV2, "into" | "land" | "sea">> & {
  /** How much bluer than red a pixel must be to count as sea. `auto`: the picture says it (engine 2). */
  land: number | "auto";
  /** Engine 2 only, and only when the DM clicked on water. */
  sea?: Point[];
};

/** `into: land`: a strip this wide, found on real pictures. */
export const LAND_FADE = 0.12;

/** What `land: auto` means in engine 1: found on six painted maps, dark and light. */
const LAND_AUTO = 9;

export function blendRecipe(b: BlendV2): BlendRecipe {
  const engine = b.engine ?? ENGINE;
  return {
    engine,
    trim: b.trim ?? 0.05,
    leaveOut: b.leaveOut ?? [],
    fade: b.fade ?? (engine === 1 ? 0.07 : FADE),
    coast: b.coast ?? 0.5,
    glow: b.glow ?? GLOW,
    land: b.land === undefined || b.land === "auto" ? (engine === 1 ? LAND_AUTO : "auto") : b.land,
    ...(engine !== 1 && b.sea?.length && { sea: b.sea }),
  };
}

/** `into: land`: the picture's edge fades into the map round it (`landEdge.ts`). */
export interface LandRecipe {
  /** How much of each fading side is cut off first, as a part of the longest side. */
  trim: number;
  leaveOut: Point[][];
  /** How wide the strip is in which it fades, as a part of the longest side. */
  fade: number;
  /** How uneven that strip is; 0 is straight. */
  coast: number;
}

/** Null for a picture that blends into the sea. */
export function landRecipe(b: BlendV2): LandRecipe | null {
  if (b.into !== "land") return null;
  return {
    trim: b.trim ?? 0,
    leaveOut: b.leaveOut ?? [],
    fade: b.fade ?? LAND_FADE,
    coast: b.coast ?? 0.5,
  };
}

export type Rgb = readonly [number, number, number];

export interface SeaRecipe {
  /** The sea far from every map; null takes it from the maps. */
  color: Rgb | null;
  /** Engine 1 only: how far a picture's sea flows out. In engine 2 its `fade` says it. */
  reach: number;
  /** Engine 2 only: how much of the water's grain shows, 1 for the usual. */
  grain: number;
}

const TEXTURE = 0.4;

export function seaRecipe(o: Pick<OceanV2, "color" | "reach" | "texture">): SeaRecipe {
  return {
    color: hexRgb(o.color),
    reach: o.reach ?? 0.5,
    grain: (o.texture ?? TEXTURE) / TEXTURE,
  };
}

/** `#18313f` as numbers; null for anything else (`auto`, or nothing written). */
export function hexRgb(hex: string | undefined): Rgb | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m && [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export const rgbHex = (c: Rgb): string =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
