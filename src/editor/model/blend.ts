/** How pictures blend into the sea (R-122) or fade into the map round them (R-125), as commands (`commands.ts`). */
import type { Point } from "@/atlas/content/schema";
import type { BlendV2, LayerV2, OceanV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { blendRecipe, ENGINE, landRecipe } from "../../../scripts/atlas/ocean/recipe";
import { allMaps, CommandError, needMap, round, withMap, type Command } from "./commands";
import { shareCovered } from "./shapeOverlap";

/** What the sliders set. `engine` and the drawn shapes aren't among them. */
export type BlendSettings = Omit<BlendV2, "into" | "engine" | "leaveOut" | "sea">;

function withBlend(
  mapId: string,
  layerId: string,
  change: (b: BlendV2 | undefined) => BlendV2 | undefined,
): Command {
  return (set) => {
    const layer = needMap(set, mapId).map.layers.find((l) => l.id === layerId);
    if (!layer) throw new CommandError("That picture is gone.");
    const next = change(layer.blend);
    if (next === layer.blend) return set;
    const { blend: _old, ...rest } = layer;
    const made: LayerV2 = next ? { ...rest, blend: next } : rest;
    return withMap(set, mapId, (m) => ({
      ...m,
      layers: m.layers.map((l) => (l === layer ? made : l)),
    }));
  };
}

const needBlend = (b: BlendV2 | undefined): BlendV2 => {
  if (!b) throw new CommandError("That picture isn't blended.");
  return b;
};
const needSea = (b: BlendV2 | undefined): BlendV2 => {
  const blend = needBlend(b);
  if (intoLand(blend)) throw new CommandError("That picture isn't blended into the sea.");
  return blend;
};

/** Its edge fades into the map round it; otherwise it blends into the sea. */
export const intoLand = (b: BlendV2 | undefined): boolean => !!b && landRecipe(b) !== null;

/** A picture does one or the other. The shapes left out go along: they are work, and mean the same in both. */
const usual = (land: boolean, leaveOut: BlendV2["leaveOut"]): BlendV2 => ({
  ...(land ? { into: "land" as const } : { engine: ENGINE }),
  ...(leaveOut && { leaveOut }),
});
const blendInto = (land: boolean) => (mapId: string, layerId: string, on: boolean) =>
  withBlend(mapId, layerId, (b) => {
    if (!on) return undefined;
    return b && intoLand(b) === land ? b : usual(land, b?.leaveOut);
  });

/** The switch. Off takes the whole recipe away; the engine is written so a later one never changes this map. */
export const blendIntoSea: (mapId: string, layerId: string, on: boolean) => Command =
  blendInto(false);
/** The other switch, for a picture that lies on land. */
export const fadeIntoMap: (mapId: string, layerId: string, on: boolean) => Command =
  blendInto(true);

export const setBlend = (mapId: string, layerId: string, patch: BlendSettings): Command =>
  withBlend(mapId, layerId, (b) => {
    const ofTheSea = patch.glow !== undefined || patch.land !== undefined;
    return { ...(ofTheSea ? needSea(b) : needBlend(b)), ...patch };
  });

/** The usual settings again. The drawn shapes and the clicks on water stay: they are work, and have their own way out. */
export const usualBlend = (mapId: string, layerId: string): Command =>
  withBlend(mapId, layerId, (b) => {
    const { engine = ENGINE, leaveOut, sea } = needBlend(b);
    if (intoLand(b)) return usual(true, leaveOut);
    return { engine, ...(leaveOut && { leaveOut }), ...(sea && { sea }) };
  });

/**
 * From the first engine to the one with water painted anew. What finds the land
 * stays; how it faded and its light go, as they meant something else.
 */
export const newerSea = (mapId: string, layerId: string): Command =>
  withBlend(mapId, layerId, (b) => {
    const { fade: _fade, glow: _glow, ...rest } = needSea(b);
    return { ...rest, engine: ENGINE };
  });

const MAX_SHAPES = 50;
/** Of the picture. A shape that covers less leaves nothing out that shows. */
const LEAST_SHARE = 1e-6;

/** Leave a shape out, drawn in the map's own pixels. What lies beside the picture is cut to its edge. */
export const leaveOut =
  (mapId: string, layerId: string, shape: readonly Point[]): Command =>
  (set) => {
    const layer = needMap(set, mapId).map.layers.find((l) => l.id === layerId);
    if (!layer) throw new CommandError("That picture is gone.");
    if ((layer.blend?.leaveOut?.length ?? 0) >= MAX_SHAPES) {
      throw new CommandError(`A picture can leave out ${MAX_SHAPES} shapes at most.`);
    }
    const parts = shape.map(([x, y]): Point => [
      (x - layer.x) / layer.width,
      (y - layer.y) / layer.height,
    ]);
    if (shareCovered(parts) < LEAST_SHARE) {
      throw new CommandError(
        "That shape leaves nothing of this picture out. Pick the picture it is painted on first.",
      );
    }
    const edge = (v: number) => round(Math.min(1, Math.max(0, v)), 4);
    const points = parts.map(([x, y]): Point => [edge(x), edge(y)]);
    return withBlend(mapId, layerId, (b) => {
      const was = needBlend(b);
      return { ...was, leaveOut: [...(was.leaveOut ?? []), points] };
    })(set);
  };

export const keepIn = (mapId: string, layerId: string, index: number): Command =>
  withBlend(mapId, layerId, (b) => {
    const { leaveOut: shapes = [], ...rest } = needBlend(b);
    const left = shapes.filter((_, i) => i !== index);
    return left.length > 0 ? { ...rest, leaveOut: left } : rest;
  });

const MAX_CLICKS = 50;

/**
 * Where the sea is, clicked in the map's own pixels, the open sea first. It takes the
 * place of earlier clicks, and of a number for `land`, which would not look at them.
 * No points: the picture says it alone again.
 */
export const showSea =
  (mapId: string, layerId: string, clicks: readonly Point[]): Command =>
  (set) => {
    const layer = needMap(set, mapId).map.layers.find((l) => l.id === layerId);
    if (!layer) throw new CommandError("That picture is gone.");
    if (clicks.length > MAX_CLICKS) {
      throw new CommandError(`${MAX_CLICKS} clicks in one picture at most.`);
    }
    const sea = clicks.map(([x, y]): Point => [
      round((x - layer.x) / layer.width, 4),
      round((y - layer.y) / layer.height, 4),
    ]);
    if (sea.some((p) => p.some((v) => v < 0 || v > 1))) {
      throw new CommandError("Click on the picture itself, not beside it.");
    }
    return withBlend(mapId, layerId, (b) => {
      const { sea: _sea, land, ...rest } = needSea(b);
      if (sea.length > 0) return { ...rest, sea };
      return land === undefined ? rest : { ...rest, land };
    })(set);
  };

/** The clicks on water in the map's own pixels. */
export const seaClicks = (layer: LayerV2): Point[] =>
  (layer.blend?.sea ?? []).map(([x, y]) => [layer.x + x * layer.width, layer.y + y * layer.height]);

/** The left out shapes in the map's own pixels. */
export const leftOutShapes = (layer: LayerV2): Point[][] =>
  (layer.blend?.leaveOut ?? []).map((shape) =>
    shape.map(([x, y]): Point => [layer.x + x * layer.width, layer.y + y * layer.height]),
  );

/** Whether some picture is blended into the sea. */
export const hasBlended = (set: SourceSet): boolean =>
  allMaps(set).some(({ map }) => map.layers.some((l) => l.blend && !intoLand(l.blend)));

/** Whether some picture is blended the first way, where the ocean says how far its colours reach. */
export const hasFlowing = (set: SourceSet): boolean =>
  allMaps(set).some(({ map }) =>
    map.layers.some((l) => l.blend && !intoLand(l.blend) && blendRecipe(l.blend).engine === 1),
  );

/** The sea's own settings. `color: undefined` takes the colour from the maps. */
export const setSea =
  (patch: Pick<OceanV2, "color" | "reach">): Command =>
  (set) => ({ ...set, atlas: { ...set.atlas, ocean: { ...set.atlas.ocean, ...patch } } });
