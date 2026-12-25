/**
 * The pictures a map is made of, as commands (`commands.ts`). Their order in
 * the file is the order they are drawn in: the first lies at the bottom.
 */
import type { LayerV2, MapV2 } from "@/atlas/content/schemaV2";
import {
  CommandError,
  needMap,
  numberedId,
  round,
  withMap,
  withWorld,
  type Command,
} from "./commands";

export interface LayerImage {
  src: string;
  /** Pixels of the picture itself. */
  width: number;
  height: number;
}

/** Bottom first, by the build's own rule (`v2Map` in `worldSources.ts`). */
export function layersInOrder(map: MapV2): LayerV2[] {
  return map.layers
    .map((layer, i) => ({ layer, z: layer.zIndex ?? i + 1 }))
    .sort((a, b) => a.z - b.z)
    .map(({ layer }) => layer);
}

/** Set the pictures in this order. `zIndex` goes: the order says it. */
const inOrder = (map: MapV2, layers: LayerV2[]): MapV2 => ({
  ...map,
  layers: layers.map(({ zIndex: _z, ...l }) => l),
});

function needLayer(map: MapV2, layerId: string): LayerV2 {
  const layer = map.layers.find((l) => l.id === layerId);
  if (!layer) throw new CommandError("That picture is gone.");
  return layer;
}

/** Lay a picture over the others, in the middle, whole and no larger than the map. */
export const addLayer =
  (mapId: string, id: string, image: LayerImage): Command =>
  (set) =>
    withMap(set, mapId, (m) => {
      const k = Math.min(1, m.width / image.width, m.height / image.height);
      const [width, height] = [round(image.width * k, 2), round(image.height * k, 2)];
      const layer: LayerV2 = {
        id,
        src: image.src,
        x: round((m.width - width) / 2, 2),
        y: round((m.height - height) / 2, 2),
        width,
        height,
      };
      return inOrder(m, [...layersInOrder(m), layer]);
    });

/** Not from the file's name: the id goes out with the map. */
export const newLayerId = (map: MapV2) =>
  numberedId("picture", new Set(map.layers.map((l) => l.id)));

export type LayerPatch = Partial<
  Pick<LayerV2, "x" | "y" | "width" | "height" | "opacity" | "name">
>;

export const updateLayer =
  (mapId: string, layerId: string, patch: LayerPatch): Command =>
  (set) => {
    needLayer(needMap(set, mapId).map, layerId);
    const next = { ...patch };
    for (const k of ["x", "y", "width", "height"] as const) {
      if (next[k] !== undefined) next[k] = round(next[k], 2);
    }
    if ((next.width ?? 1) <= 0 || (next.height ?? 1) <= 0) {
      throw new CommandError("The picture needs a size.");
    }
    if (next.opacity !== undefined) next.opacity = Math.min(1, Math.max(0, next.opacity));
    return withMap(set, mapId, (m) => ({
      ...m,
      layers: m.layers.map((l) => {
        if (l.id !== layerId) return l;
        const { name, ...rest } = { ...l, ...next };
        return name?.trim() ? { ...rest, name: name.trim() } : rest;
      }),
    }));
  };

/** One step up (towards the viewer) or down. */
export const moveLayer =
  (mapId: string, layerId: string, step: 1 | -1): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    needLayer(map, layerId);
    const order = layersInOrder(map);
    const from = order.findIndex((l) => l.id === layerId);
    const to = from + step;
    if (to < 0 || to >= order.length) return set;
    [order[from], order[to]] = [order[to], order[from]];
    return withMap(set, mapId, (m) => inOrder(m, order));
  };

export const removeLayer =
  (mapId: string, layerId: string): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    needLayer(map, layerId);
    if (map.layers.length < 2) throw new CommandError("A map keeps at least one picture.");
    return withMap(set, mapId, (m) => ({ ...m, layers: m.layers.filter((l) => l.id !== layerId) }));
  };

/** How far the new picture's proportions may be off: a pixel or so of rounding. */
const MAX_STRETCH = 0.01;

/**
 * Put a better version of a picture in its place. It covers the same part of
 * the map, so pins, routes, areas and fog keep their places; other proportions
 * would shift them, so those are refused. Its credit goes with it.
 */
export const replaceLayerImage =
  (mapId: string, layerId: string, image: LayerImage): Command =>
  (set) => {
    const { world, map } = needMap(set, mapId);
    const old = needLayer(map, layerId);
    const off = image.width / image.height / (old.width / old.height);
    if (Math.abs(off - 1) > MAX_STRETCH) {
      throw new CommandError(
        "That picture has other proportions, so everything on the map would shift. Crop it to the same part of the map first.",
      );
    }
    const next = withMap(set, mapId, (m) => ({
      ...m,
      layers: m.layers.map((l) => {
        if (l.id !== layerId) return l;
        const { tileSrc: _tiles, ...rest } = l;
        return { ...rest, src: image.src };
      }),
    }));
    const credit = set.worlds.get(world)?.assetCredits?.[old.src];
    if (!credit) return next;
    return withWorld(next, world, (w) => ({
      ...w,
      assetCredits: { ...w.assetCredits, [image.src]: credit },
    }));
  };
