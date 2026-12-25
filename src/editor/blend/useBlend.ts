/** The live preview of the sea (R-122) for the view on screen, and what the panels need of it. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { BlendV2, OceanV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { allMaps, type FoundMap } from "../model/commands";
import { layerPath, type TreeBlend } from "../model/tree";
import { blendApi, type SeaRequest } from "./api";
import { BlendPreviews, type ShownPicture, type WantedPicture } from "./previews";

const slotOf = (mapId: string, layerId: string) => JSON.stringify([mapId, layerId]);

type SeaSettings = Pick<OceanV2, "color" | "reach">;

/** For the panels: what a slider passes on its way, and how the preview is doing. */
export interface BlendTools {
  /** The recipe under a moving slider; null when it is let go. */
  tryPicture: (at: { mapId: string; layerId: string; blend: BlendV2 } | null) => void;
  /** The same for the ocean's own settings. */
  trySea: (sea: SeaSettings | null) => void;
  picture: (mapId: string, layerId: string) => ShownPicture | undefined;
  /** The sea of the view on screen, as it shows now. */
  seaColor: string | undefined;
  seaProblem: string | undefined;
  retry: () => void;
}

export const BlendContext = createContext<BlendTools>({
  tryPicture: () => {},
  trySea: () => {},
  picture: () => undefined,
  seaColor: undefined,
  seaProblem: undefined,
  retry: () => {},
});
export const useBlendTools = () => useContext(BlendContext);

function seaRequest(
  set: SourceSet,
  viewId: string | null,
  maps: FoundMap[],
  ocean: SeaSettings,
  recipeOf: (mapId: string, layer: { id: string; blend?: BlendV2 }) => BlendV2 | undefined,
): SeaRequest | null {
  const blended = maps.flatMap(({ world, map }) => {
    const layers = map.layers.flatMap(({ id, src, x, y, width, height, blend }) => {
      const recipe = recipeOf(map.id, { id, blend });
      return recipe
        ? [{ id, path: layerPath(world, src), x, y, width, height, blend: recipe }]
        : [];
    });
    const { id, width, height, wrapX } = map;
    return layers.length > 0 ? [{ id, width, height, wrapX, layers }] : [];
  });
  if (blended.length === 0) return null;
  const { color, reach } = ocean;
  const here = new Set(blended.map((m) => m.id));
  return {
    view: viewId,
    ocean: { color, reach },
    onOcean: viewId === null ? set.atlas.onOcean.filter((p) => here.has(p.map)) : [],
    maps: blended,
  };
}

/**
 * `hidden`: the chosen campaign doesn't get this map, so its sea isn't in their
 * ocean either. `plain`: show this map's originals, to draw on them.
 */
export function useBlend({
  set,
  viewId,
  hidden,
  plain,
}: {
  set: SourceSet;
  viewId: string | null;
  hidden: (mapId: string) => boolean;
  plain: string | null;
}): { tree: TreeBlend; tools: BlendTools } {
  const [previews] = useState(() => new BlendPreviews(blendApi));
  const shown = useSyncExternalStore(previews.subscribe, previews.getShown);
  const [trying, tryPicture] = useState<{
    mapId: string;
    layerId: string;
    blend: BlendV2;
  } | null>(null);
  const [seaTried, trySea] = useState<SeaSettings | null>(null);

  // The maps whose pictures this view draws.
  const inView = useMemo(() => {
    const maps = allMaps(set);
    if (viewId !== null) return maps.filter(({ map }) => map.id === viewId);
    const placed = new Set(set.atlas.onOcean.map((p) => p.map));
    return maps.filter(({ map }) => placed.has(map.id));
  }, [set, viewId]);
  const giving = inView
    .filter(({ map }) => viewId !== null || !hidden(map.id))
    .map(({ map }) => map.id)
    .join(" ");

  useEffect(() => {
    const recipeOf = (mapId: string, l: { id: string; blend?: BlendV2 }) =>
      l.blend && trying?.mapId === mapId && trying.layerId === l.id ? trying.blend : l.blend;
    const pictures = inView.flatMap(({ world, map }) =>
      map.layers.flatMap((l): WantedPicture[] => {
        const blend = recipeOf(map.id, l);
        if (!blend) return [];
        const slot = slotOf(map.id, l.id);
        const moving = trying?.mapId === map.id && trying.layerId === l.id;
        return [{ slot, path: layerPath(world, l.src), blend, moving }];
      }),
    );
    const gives = new Set(giving.split(" "));
    const maps = inView.filter(({ map }) => gives.has(map.id));
    const ocean = seaTried ?? set.atlas.ocean;
    previews.want(pictures, seaRequest(set, viewId, maps, ocean, recipeOf));
  }, [previews, set, viewId, inView, giving, trying, seaTried]);
  useEffect(() => () => previews.stop(), [previews]);

  const { pictures, sea, seaProblem } = shown;
  const tree = useMemo<TreeBlend>(
    () => ({
      layers: (mapId, layers) =>
        mapId === plain
          ? layers
          : layers.map((l) => {
              const url = pictures.get(slotOf(mapId, l.id))?.url;
              return url ? { ...l, src: url, blended: true } : l;
            }),
      seaOf: (mapId) => (mapId === viewId ? sea : null),
    }),
    [pictures, sea, viewId, plain],
  );
  const picture = useCallback(
    (mapId: string, layerId: string) => pictures.get(slotOf(mapId, layerId)),
    [pictures],
  );
  const seaColor = sea?.color;
  const tools = useMemo<BlendTools>(
    () => ({
      tryPicture,
      trySea,
      picture,
      seaColor,
      seaProblem,
      retry: () => previews.retry(),
    }),
    [picture, seaColor, seaProblem, previews],
  );
  return { tree, tools };
}
