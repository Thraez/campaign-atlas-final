/** The live preview of the sea (R-122) and of edges that fade (R-125) for the view on screen, and what the panels need of it. */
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
import { blendRecipe } from "../../../scripts/atlas/ocean/recipe";
import { intoLand } from "../model/blend";
import { allMaps, type FoundMap } from "../model/commands";
import { layerPath, type TreeBlend } from "../model/tree";
import { blendApi, type FadesOn, type PictureOn, type SeaRequest } from "./api";
import { BlendPreviews, type ShownPicture, type WantedPicture } from "./previews";

const slotOf = (mapId: string, layerId: string) => JSON.stringify([mapId, layerId]);

/** Nothing to see: what stands in for a picture that isn't made yet. */
const NOTHING =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";

type SeaSettings = Pick<OceanV2, "color" | "reach" | "texture">;

type Trying = { mapId: string; layerId: string; blend: BlendV2 } | null;
const isSoft = (b: BlendV2) => !intoLand(b) && blendRecipe(b).engine !== 1;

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

/** A map's blended pictures; the one under a moving slider with the recipe it passes. */
function blendedLayers(world: string, map: FoundMap["map"], trying: Trying) {
  return map.layers.flatMap(({ id, src, x, y, width, height, opacity, blend: saved }) => {
    if (!saved) return [];
    const moving = trying?.mapId === map.id && trying.layerId === id;
    const blend = moving ? trying.blend : saved;
    const place = { id, path: layerPath(world, src), x, y, width, height, opacity };
    return [{ ...place, blend, ...(moving && isSoft(blend) && { quick: true }) }];
  });
}

/** The map of a picture of engine 2, with those of its pictures that change its water. */
function pictureOn(
  world: string,
  map: FoundMap["map"],
  layer: string,
  texture?: number,
): PictureOn {
  // The picture's own recipe goes beside this, and those next to it are asked for once a slider rests.
  const layers = blendedLayers(world, map, null)
    .filter((l) => l.id === layer || isSoft(l.blend))
    .map((l) => (l.id === layer ? { ...l, blend: {} } : l));
  return { layer, texture, map: { width: map.width, wrapX: map.wrapX, layers } };
}

/** The map of a picture whose edge fades: where all its pictures lie says which sides, and how wide. */
function fadesOn({ id, width, height, wrapX, layers }: FoundMap["map"], layer: string): FadesOn {
  const places = layers.map((l) => ({ id: l.id, x: l.x, y: l.y, width: l.width, height: l.height, rotation: l.rotation })); // prettier-ignore
  return { layer, map: { id, width, height, wrapX, layers: places } };
}

function seaRequest(
  set: SourceSet,
  maps: FoundMap[],
  ocean: SeaSettings,
  trying: Trying,
): SeaRequest | null {
  const blended = maps.flatMap(({ world, map }) => {
    const layers = blendedLayers(world, map, trying).filter((l) => !intoLand(l.blend));
    const { id, width, height, wrapX, oceanColor } = map;
    return layers.length > 0 ? [{ id, width, height, wrapX, oceanColor, layers }] : [];
  });
  if (blended.length === 0) return null;
  const { color, reach, texture } = ocean;
  const here = new Set(blended.map((m) => m.id));
  return {
    view: null,
    ocean: { width: set.atlas.ocean.width, height: set.atlas.ocean.height, color, reach, texture },
    onOcean: set.atlas.onOcean.filter((p) => here.has(p.map)),
    maps: blended,
  };
}

/**
 * The canvas is one scene (R-123): it shows the maps round the one in view and inside it, all on
 * the ocean's sea. So the pictures and the sea are the same in every view.
 *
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
  const [trying, tryPicture] = useState<Trying>(null);
  const [seaTried, trySea] = useState<SeaSettings | null>(null);

  // The pictures of the one in view are made first. Then those that fade into the land: they are
  // quick, where the lands and their water take seconds each.
  const maps = useMemo(() => {
    const turn = ({ map }: FoundMap) =>
      map.id === viewId ? 0 : map.layers.some((l) => intoLand(l.blend)) ? 1 : 2;
    return [...allMaps(set)].sort((a, b) => turn(a) - turn(b));
  }, [set, viewId]);
  const giving = set.atlas.onOcean
    .map((p) => p.map)
    .filter((id) => !hidden(id))
    .join(" ");

  useEffect(() => {
    const { texture } = set.atlas.ocean;
    const pictures = maps.flatMap(({ world, map }) =>
      blendedLayers(world, map, trying).map(({ id, path, blend }): WantedPicture => {
        const slot = slotOf(map.id, id);
        const moving = trying?.mapId === map.id && trying.layerId === id;
        const on = intoLand(blend)
          ? fadesOn(map, id)
          : isSoft(blend)
            ? pictureOn(world, map, id, texture)
            : undefined;
        return { slot, path, blend, on, moving };
      }),
    );
    const gives = new Set(giving.split(" "));
    // In the file's order, which is the same from every view.
    const giver = allMaps(set).filter(({ map }) => gives.has(map.id));
    const ocean = seaTried ?? set.atlas.ocean;
    previews.want(pictures, seaRequest(set, giver, ocean, trying));
  }, [previews, set, maps, giving, trying, seaTried]);
  useEffect(() => () => previews.stop(), [previews]);

  const { pictures, sea, seaProblem } = shown;
  const tree = useMemo<TreeBlend>(
    () => ({
      layers: (mapId, layers) =>
        mapId === plain
          ? layers.map((l) => ({ ...l, softEdge: undefined }))
          : layers.map((l) => {
              const { url, problem } = pictures.get(slotOf(mapId, l.id)) ?? {};
              // One that goes into the land comes when it is made. Its original would show what is left
              // out, and cover the land with it; it shows only when the blended one can't be made.
              // Not by `softEdge`: a map of two pictures, or one that goes round, has none.
              const src = url ?? (l.blended && !problem ? NOTHING : undefined);
              return src ? { ...l, src, blended: true, softEdge: undefined } : l;
            }),
      seaOf: (mapId) => (mapId === null ? sea : null),
    }),
    [pictures, sea, plain],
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
