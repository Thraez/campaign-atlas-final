/** How pictures blend into the sea (R-122), as commands (`commands.ts`). */
import type { Point } from "@/atlas/content/schema";
import type { BlendV2, LayerV2, OceanV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { allMaps, CommandError, needMap, round, withMap, type Command } from "./commands";

/** What the sliders set. `engine` and the drawn shapes aren't among them. */
export type BlendSettings = Omit<BlendV2, "engine" | "leaveOut">;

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
  if (!b) throw new CommandError("That picture isn't blended into the sea.");
  return b;
};

/** The switch. Off takes the whole recipe away; the engine is written so a later one never changes this map. */
export const blendIntoSea = (mapId: string, layerId: string, on: boolean): Command =>
  withBlend(mapId, layerId, (b) => (on ? (b ?? { engine: 1 }) : undefined));

export const setBlend = (mapId: string, layerId: string, patch: BlendSettings): Command =>
  withBlend(mapId, layerId, (b) => ({ ...needBlend(b), ...patch }));

/** The usual settings again. The drawn shapes stay: they are work, and have their own way out. */
export const usualBlend = (mapId: string, layerId: string): Command =>
  withBlend(mapId, layerId, (b) => {
    const { engine = 1, leaveOut } = needBlend(b);
    return { engine, ...(leaveOut && { leaveOut }) };
  });

const MAX_SHAPES = 50;

/** Leave a shape out, drawn in the map's own pixels. What lies beside the picture is cut to its edge. */
export const leaveOut =
  (mapId: string, layerId: string, shape: readonly Point[]): Command =>
  (set) => {
    const layer = needMap(set, mapId).map.layers.find((l) => l.id === layerId);
    if (!layer) throw new CommandError("That picture is gone.");
    if ((layer.blend?.leaveOut?.length ?? 0) >= MAX_SHAPES) {
      throw new CommandError(`A picture can leave out ${MAX_SHAPES} shapes at most.`);
    }
    const part = (v: number, from: number, size: number) =>
      round(Math.min(1, Math.max(0, (v - from) / size)), 4);
    const points = shape.map(([x, y]): Point => [
      part(x, layer.x, layer.width),
      part(y, layer.y, layer.height),
    ]);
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

/** The left out shapes in the map's own pixels. */
export const leftOutShapes = (layer: LayerV2): Point[][] =>
  (layer.blend?.leaveOut ?? []).map((shape) =>
    shape.map(([x, y]): Point => [layer.x + x * layer.width, layer.y + y * layer.height]),
  );

/** Whether some picture is blended into the sea. */
export const hasBlended = (set: SourceSet): boolean =>
  allMaps(set).some(({ map }) => map.layers.some((l) => l.blend));

/** The sea's own settings. `color: undefined` takes the colour from the maps. */
export const setSea =
  (patch: Pick<OceanV2, "color" | "reach">): Command =>
  (set) => ({ ...set, atlas: { ...set.atlas, ocean: { ...set.atlas.ocean, ...patch } } });
