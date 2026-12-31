/**
 * The store's source set as the shared canvas reads it (ADR-0005): an
 * `AtlasProject` with every map, whatever its visibility, and the map tree
 * built from it. The editor is the DM's tool, so nothing is filtered here.
 */
import type { AtlasProject, MapDocument, MapLayer, SeaTint } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { placementCorners } from "@/atlas/canvas/canvasGeometry";
import { buildMapTree, type MapTree } from "@/atlas/ocean/mapTree";
import { softEdge } from "../../../scripts/atlas/ocean/landEdge";
import { landRecipe } from "../../../scripts/atlas/ocean/recipe";
import { allMaps } from "./commands";

/** A layer's path under the content root. */
export const layerPath = (world: string, src: string) => `${world}/_atlas/${src}`;

/**
 * A map's pictures as the canvas and the small map draw them. One that fades into the land has no
 * edge from the start: until its blended picture is there, the original has a soft one.
 */
export const drawnLayers = (
  world: string,
  map: MapV2,
  imageUrl: (path: string) => string,
  strength = 1,
): MapLayer[] =>
  map.layers.map(({ name: _name, ...l }, i) => {
    const land = l.blend && landRecipe(l.blend);
    return {
      ...l,
      tileSrc: undefined,
      src: imageUrl(layerPath(world, l.src)),
      opacity: (l.opacity ?? 1) * strength,
      zIndex: l.zIndex ?? i + 1,
      ...(land && { blended: true, softEdge: softEdge(map, l, land) }),
    };
  });

/** The blended pictures there are, and the sea round the maps of the view. */
export interface TreeBlend {
  /** A map's pictures, the blended ones in place of their originals. */
  layers: (mapId: string, layers: MapLayer[]) => MapLayer[];
  /** Of a map, or of the ocean for null. A colour the map has of its own is in it already. */
  seaOf: (mapId: string | null) => { color: string; tint?: SeaTint } | null;
}

export function buildEditorTree(
  set: SourceSet,
  imageUrl: (path: string) => string,
  opts: {
    /** Leave this map (and what is inside it) out: Align draws it itself. */
    omit?: string;
    /** Leave one picture of a map out: it is drawn with handles instead. */
    omitLayer?: { mapId: string; layerId: string };
    /** Draw this map without its pictures. */
    noPictures?: string;
    /** Draw this map faded and marked: the chosen campaign can't see it. */
    hidden?: (mapId: string) => boolean;
    /** Mark this map but don't fade it: no campaign sees it, while everything is shown. */
    unseen?: (mapId: string) => boolean;
    /** Show pictures blended into the sea, and the sea's colours (R-122). */
    blend?: TreeBlend;
  } = {},
): MapTree {
  const { omit, omitLayer, noPictures, hidden, unseen, blend } = opts;
  const maps = allMaps(set)
    .filter(({ map }) => map.id !== omit)
    .map(({ world, map }): MapDocument => {
      const { visibility: _v, pins: _p, regions: _r, routes: _t, sound: _s, ...rest } = map;
      const faded = !!hidden?.(map.id);
      const layers =
        map.id === noPictures
          ? []
          : drawnLayers(world, map, imageUrl, faded ? 0.4 : 1).filter(
              (l) => map.id !== omitLayer?.mapId || l.id !== omitLayer.layerId,
            );
      const sea = blend?.seaOf(map.id);
      return {
        ...rest,
        name: faded || unseen?.(map.id) ? `${map.name} (hidden)` : map.name,
        worldId: world,
        water: set.worlds.get(world)?.water,
        layers: blend ? blend.layers(map.id, layers) : layers,
        ...(sea && { oceanColor: sea.color, tint: sea.tint }),
      } as MapDocument;
    });
  const project: AtlasProject = {
    version: "editor",
    publishedAt: "",
    worlds: [],
    ocean: {
      ...set.atlas.ocean,
      ...blend?.seaOf(null),
      onOcean: set.atlas.onOcean.filter((p) => p.map !== omit),
    },
    maps,
    entities: [],
    placements: [],
    assets: [],
  };
  const tree = buildMapTree(project);
  // The map being placed is drawn with handles, not here, but still belongs to the
  // ocean's fit: without it the floor rose and zoomed past it and its handles (R-96).
  const left = set.atlas.onOcean.find((p) => p.map === omit);
  const map = left && allMaps(set).find(({ map }) => map.id === omit)?.map;
  if (tree.ocean && left && map) tree.ocean.keepInView = placementCorners(left, map);
  return tree;
}
