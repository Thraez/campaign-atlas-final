/**
 * The DM build of v2 content names each map image and sound as its world file
 * does (`images/<file>`, `audio/<file>`, in `<world>/_atlas/`), and nothing
 * serves those folders at the site's address. For `/atlas` in the dev server,
 * point them at the new editor's loopback-only routes (R-67).
 */
import { DEV_EDITOR_V2_PATHS } from "./devRoutes";

interface Heard {
  bed?: { src?: unknown; srcFallback?: unknown };
}
interface DmAtlas {
  maps?: {
    id?: string;
    worldId?: string;
    layers?: { id?: string; src?: unknown; blended?: boolean; softEdge?: unknown }[];
    soundscape?: { areas?: Heard[] };
  }[];
  ocean?: { sound?: Heard & { world?: string } };
}

export function serveDmMapFiles(atlasJson: string): string {
  const atlas = JSON.parse(atlasJson) as DmAtlas;
  /** The dev server's address of a file in the world's folder; anything else stays as it is. */
  const at = (world: string | undefined, route: string, folder: string, src: unknown) =>
    typeof src === "string" && src.startsWith(folder)
      ? `${route}?${new URLSearchParams({ path: `${world}/_atlas/${src}` })}`
      : src;
  const hear = (world: string | undefined, { bed }: Heard) => {
    if (!bed) return;
    bed.src = at(world, DEV_EDITOR_V2_PATHS.audio, "audio/", bed.src);
    bed.srcFallback = at(world, DEV_EDITOR_V2_PATHS.audio, "audio/", bed.srcFallback);
  };
  for (const map of atlas.maps ?? []) {
    for (const layer of map.layers ?? []) {
      const src = at(map.worldId, DEV_EDITOR_V2_PATHS.image, "images/", layer.src);
      // One that fades into the land comes blended, as the editor's preview is.
      const world = `${map.worldId}`;
      const path = `${world}/_atlas/${layer.src}`;
      const spot = { world, map: `${map.id}`, layer: `${layer.id}`, path };
      // An atlas built before R-129 still has it.
      delete layer.softEdge;
      layer.src =
        layer.blended && src !== layer.src
          ? `${DEV_EDITOR_V2_PATHS.blendedImage}?${new URLSearchParams(spot)}`
          : src;
    }
    for (const area of map.soundscape?.areas ?? []) hear(map.worldId, area);
  }
  const sound = atlas.ocean?.sound;
  if (sound) hear(sound.world, sound);
  return JSON.stringify(atlas);
}
