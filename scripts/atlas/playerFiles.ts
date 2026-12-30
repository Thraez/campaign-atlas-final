/**
 * What a player build may contain under its `atlas/` dir (eval-2026-10/40).
 *
 * Vite copies all of `public/atlas/` into `dist/`, and `public/atlas/` is also
 * the DM's store, so any file dropped there (a `world.yaml` with fog polygons,
 * a note) would ship. This is the one allowlist: the prune plugin removes
 * everything else from the player output, and `check-player-files` fails a
 * build that still has anything else. Paths are relative to the atlas dir,
 * forward slashes, e.g. `assets/maps/world.fog.png`.
 *
 * Allowed:
 *   - the JSON the player fetches: `atlas.json` and `search-index.json`
 *     (`src/atlas/content/loader.ts`);
 *   - `revealed.json` (`SearchPalette`'s "recently revealed", see
 *     `revealed.ts`), only when it is exactly `{ ids: string[] }` and every id
 *     is a note of the `atlas.json` beside it. Not `.last-published.json`: it
 *     is a whole earlier atlas, since-hidden notes included, and only the
 *     editor's diff reads it (arch-2026-11/05);
 *   - images anywhere under the atlas dir except `assets/audio/`, of any type
 *     in `IMAGE_EXTENSIONS` (fog masks and map layers are images); which
 *     images may ship is the image prune's call;
 *   - content-hashed audio directly in `assets/audio/` that `atlas.json`
 *     references (a sound area's bed `src` or `srcFallback`), whatever its
 *     extension. Not the audio `manifest.json`: only the editor reads it, and
 *     it lists the DM's source bed names. Not the source-named beds either;
 *   - empty `.gitkeep` placeholders.
 */
import fs from "node:fs";
import path from "node:path";
import { IMAGE_EXTENSIONS } from "./assetRefs";
import { HASHED_NAME } from "./hashAudioAssets";
import { toAssetPath } from "./playerImageRefs";
import { REVEALED_FILE, revealedFindings } from "./revealed";

const ATLAS_JSON = new Set(["atlas.json", "search-index.json"]);

/**
 * True when a player build may ship `rel` (a path relative to its atlas dir)
 * of `size` bytes. `audioRefs` is the audio the player `atlas.json`
 * references (see `readPlayerAudioRefs`). `revealed.json` depends on its
 * content, so it is refused here; `disallowedPlayerFiles` checks it.
 */
export function isAllowedPlayerFile(
  rel: string,
  size: number,
  audioRefs: ReadonlySet<string>,
): boolean {
  const parts = rel.split("/");
  const name = parts[parts.length - 1];
  if (name === ".gitkeep") return size === 0;
  if (parts.length === 1 && ATLAS_JSON.has(name)) return true;
  if (parts[0] === "assets" && parts[1] === "audio") {
    return parts.length === 3 && HASHED_NAME.test(name) && audioRefs.has(rel);
  }
  return IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/**
 * The audio paths (relative to `atlasDir`) the player `atlas.json` there
 * references: the bed `src` and `srcFallback` of every map's sound areas and
 * of the ocean. Empty when there is no `atlas.json`; throws, naming the file, when it is not valid JSON.
 */
export function readPlayerAudioRefs(atlasDir: string): Set<string> {
  const refs = new Set<string>();
  const file = path.join(atlasDir, "atlas.json");
  if (!fs.existsSync(file)) return refs;
  type Heard = { bed?: Record<string, unknown> };
  let atlas: { maps?: { soundscape?: { areas?: Heard[] } }[]; ocean?: { sound?: Heard } };
  try {
    atlas = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`player JSON ${file} is not valid JSON: ${(err as Error).message}`);
  }
  const heard = (atlas.maps ?? []).flatMap((map) => map.soundscape?.areas ?? []);
  if (atlas.ocean?.sound) heard.push(atlas.ocean.sound);
  for (const { bed } of heard) {
    for (const src of [bed?.src, bed?.srcFallback]) {
      const p = typeof src === "string" ? toAssetPath(src) : null;
      if (p) refs.add(p);
    }
  }
  return refs;
}

/**
 * True when `<atlasDir>/revealed.json` may ship: valid JSON that
 * `revealedFindings` passes against the `atlas.json` beside it.
 */
function revealedMayShip(atlasDir: string): boolean {
  try {
    const read = (name: string): unknown =>
      JSON.parse(fs.readFileSync(path.join(atlasDir, name), "utf8"));
    return revealedFindings(read(REVEALED_FILE), read("atlas.json")).length === 0;
  } catch {
    return false;
  }
}

/** Every file under `atlasDir` the allowlist refuses, relative and sorted. [] when absent. */
export function disallowedPlayerFiles(atlasDir: string): string[] {
  if (!fs.existsSync(atlasDir)) return [];
  const audioRefs = readPlayerAudioRefs(atlasDir);
  return fs
    .readdirSync(atlasDir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => path.join(e.parentPath, e.name))
    .filter((abs) => {
      const rel = path.relative(atlasDir, abs).split(path.sep).join("/");
      if (rel === REVEALED_FILE) return !(fs.lstatSync(abs).isFile() && revealedMayShip(atlasDir));
      return !isAllowedPlayerFile(rel, fs.lstatSync(abs).size, audioRefs);
    })
    .map((abs) => path.relative(atlasDir, abs).split(path.sep).join("/"))
    .sort();
}
