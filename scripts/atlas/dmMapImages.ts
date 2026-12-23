/**
 * The DM build of v2 content names each map image as its world file does
 * (`images/<file>`, in `<world>/_atlas/`), and nothing serves that folder at
 * the site's address. For `/atlas` in the dev server, point them at the new
 * editor's loopback-only image route (R-67).
 */
import { DEV_EDITOR_V2_PATHS } from "./devRoutes";

interface DmAtlas {
  maps?: { worldId?: string; layers?: { src?: unknown }[] }[];
}

export function serveDmMapImages(atlasJson: string): string {
  const atlas = JSON.parse(atlasJson) as DmAtlas;
  for (const map of atlas.maps ?? []) {
    for (const layer of map.layers ?? []) {
      if (typeof layer.src !== "string" || !layer.src.startsWith("images/")) continue;
      const path = `${map.worldId}/_atlas/${layer.src}`;
      layer.src = `${DEV_EDITOR_V2_PATHS.image}?${new URLSearchParams({ path })}`;
    }
  }
  return JSON.stringify(atlas);
}
