/**
 * Stage: the pictures of a v2 note, copied into the campaign's store (R-61).
 *
 * A v2 note names a picture in its world's `_atlas/images/` folder, in
 * `atlas.images` or with `![[name.png]]`. Only pictures of notes that ship to
 * the campaign are read. Each is copied to `assets/images/<sha256>.<ext>` and
 * every mention of it is rewritten to that name, so no DM file name ships.
 *
 * Fail closed: a picture that is missing, outside the folder, a link or not
 * PNG, JPEG or WebP is an error, and so is one that is the image of a map
 * hidden from the campaign (`refuseHiddenMapImages`). A fogged map's original
 * is caught by `planMapImages`, which checks every file already in the store.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { Entity, MapDocument } from "../../../src/atlas/content/schema";
import {
  extractImageEmbedFilenames,
  renameImageEmbeds,
} from "../../../src/atlas/content/renderEntityMarkdown";
import { fileInside, fingerprint, hashName, STORE_DIR, type StoreFiles } from "./campaignStore";

/** Where copied note pictures go, relative to the store. `![[name]]` resolves here too. */
const IMAGES_DIR = "assets/images";
const FORMATS: Record<string, string> = {
  ".png": "png",
  ".jpg": "jpeg",
  ".jpeg": "jpeg",
  ".webp": "webp",
};

const isExternal = (src: string) => /^(https?:|data:|blob:)/i.test(src);

/**
 * A picture as a note writes it, as a path in its world's `_atlas/` folder.
 * v1's `atlas/assets/images/x.png` reads as `images/x.png`, so a note keeps
 * working when the migration moves the file.
 */
export function noteImagePath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^(?:atlas\/)?assets\/images\//, "images/");
}

export interface NoteWithBody {
  entity: Entity;
  /** The body without DM blocks: only its embeds ship. */
  rawBody: string;
}

/**
 * Copy every shipped note's pictures into `files` and rewrite the mentions, in
 * place. `renamed` collects, per world, the authored path to the shipped one
 * (the credit registry is keyed by path).
 */
export async function planNoteImages(
  notes: NoteWithBody[],
  assetDirOf: (worldId: string) => string | undefined,
  files: StoreFiles,
  renamed: Map<string, Map<string, string>>,
  errors: string[],
): Promise<void> {
  for (const item of notes) {
    const { entity } = item;
    const world = entity.world ?? "";
    const plan = async (raw: string): Promise<string | null> => {
      const rel = noteImagePath(raw);
      const fail = (why: string) => {
        errors.push(`entity "${entity.id}": picture "${raw}" ${why}`);
        return null;
      };
      const dir = assetDirOf(world);
      if (!rel.startsWith("images/")) return fail("must be in its world's _atlas/images folder");
      const abs = dir ? fileInside(path.join(dir, "images"), rel.slice("images/".length)) : null;
      if (!abs) return fail("is not inside its world's _atlas/images folder");
      const format = FORMATS[path.extname(abs).toLowerCase()];
      if (!format) return fail("must be a PNG, JPEG or WebP file");
      let bytes: Buffer;
      try {
        // A link could lead out of the folder, to a file the DM never meant to publish.
        const real = fs.realpathSync.native(abs);
        const folder = fs.realpathSync.native(path.join(dir!, "images"));
        if (fileInside(folder, path.relative(folder, real)) === null) {
          return fail("is a link out of its world's _atlas/images folder");
        }
        bytes = fs.readFileSync(real);
        if ((await sharp(bytes).metadata()).format !== format) {
          return fail(`is not really a ${format} file`);
        }
      } catch {
        return fail("can't be read");
      }
      const name = hashName(bytes, rel, 16);
      files.set(`${IMAGES_DIR}/${name}`, bytes);
      if (!renamed.has(world)) renamed.set(world, new Map());
      renamed.get(world)!.set(rel, `${STORE_DIR}/${IMAGES_DIR}/${name}`);
      return name;
    };

    const images: string[] = [];
    for (const raw of entity.images) {
      if (!raw || isExternal(raw)) {
        if (raw) images.push(raw);
        continue;
      }
      const name = await plan(raw);
      if (name) images.push(`${STORE_DIR}/${IMAGES_DIR}/${name}`);
    }
    entity.images = images;

    const embeds = new Map<string, string>();
    for (const file of new Set(extractImageEmbedFilenames(item.rawBody))) {
      const name = await plan(`images/${file}`);
      if (name) embeds.set(file, name);
    }
    if (embeds.size > 0) {
      entity.body = renameImageEmbeds(entity.body, embeds);
      item.rawBody = renameImageEmbeds(item.rawBody, embeds);
    }
  }
}

/**
 * An error for every note picture in `files` that is the image of a map this
 * campaign doesn't get, by its bytes or its pixels: the note would show what
 * the map's visibility hides.
 */
export async function refuseHiddenMapImages(
  hiddenMaps: MapDocument[],
  assetDirOf: (worldId: string) => string | undefined,
  files: StoreFiles,
  errors: string[],
): Promise<void> {
  const pictures = [...files].filter(([rel]) => rel.startsWith(`${IMAGES_DIR}/`));
  if (pictures.length === 0) return;
  const prints = new Set<string>();
  const key = (p: { width: number; height: number; rgba: string }) =>
    `${p.width}x${p.height}:${p.rgba}`;
  for (const m of hiddenMaps) {
    const dir = assetDirOf(m.worldId);
    for (const layer of m.layers ?? []) {
      const abs = dir && layer.src && !isExternal(layer.src) ? fileInside(dir, layer.src) : null;
      if (!abs || !fs.existsSync(abs)) continue;
      const print = await fingerprint(fs.readFileSync(abs));
      if (print) prints.add(key(print));
    }
  }
  if (prints.size === 0) return;
  for (const [rel, bytes] of pictures) {
    const print = await fingerprint(bytes);
    if (print && prints.has(key(print))) {
      // Names no map: the message reaches the console of a player build.
      errors.push(`note picture "${rel}" is the image of a map hidden from this campaign`);
    }
  }
}

/**
 * A world's credit registry, keyed by the paths that ship. A credit for a file
 * that doesn't ship is left out: its key would name a DM file.
 */
export function rekeyAssetCredits<T>(
  registry: Record<string, T> | undefined,
  renamed: ReadonlyMap<string, string> | undefined,
): Record<string, T> | undefined {
  if (!registry) return undefined;
  const out: Record<string, T> = {};
  for (const [src, credit] of Object.entries(registry)) {
    if (isExternal(src)) out[src] = credit;
    const shipped = renamed?.get(noteImagePath(src));
    if (shipped) out[shipped] = credit;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
