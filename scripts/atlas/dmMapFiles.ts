/**
 * The DM build of v2 content names each map image and sound as its world file
 * does (`images/<file>`, `audio/<file>`, in `<world>/_atlas/`), and nothing
 * serves those folders at the site's address. For `/atlas` in the dev server,
 * point them at the new editor's loopback-only routes (R-67).
 */
import { DEV_EDITOR_V2_PATHS } from "./devRoutes";

interface DmAtlas {
  maps?: {
    worldId?: string;
    layers?: { src?: unknown }[];
    soundscape?: { areas?: { bed?: { src?: unknown; srcFallback?: unknown } }[] };
  }[];
}

export function serveDmMapFiles(atlasJson: string): string {
  const atlas = JSON.parse(atlasJson) as DmAtlas;
  for (const map of atlas.maps ?? []) {
    /** The dev server's address of a file in the world's folder; anything else stays as it is. */
    const at = (route: string, folder: string, src: unknown) =>
      typeof src === "string" && src.startsWith(folder)
        ? `${route}?${new URLSearchParams({ path: `${map.worldId}/_atlas/${src}` })}`
        : src;
    for (const layer of map.layers ?? []) {
      layer.src = at(DEV_EDITOR_V2_PATHS.image, "images/", layer.src);
    }
    for (const { bed } of map.soundscape?.areas ?? []) {
      if (!bed) continue;
      bed.src = at(DEV_EDITOR_V2_PATHS.audio, "audio/", bed.src);
      bed.srcFallback = at(DEV_EDITOR_V2_PATHS.audio, "audio/", bed.srcFallback);
    }
  }
  return JSON.stringify(atlas);
}
