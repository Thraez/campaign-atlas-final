/**
 * Map images for the new editor (ADR-0005): serve one, upload one, and move
 * one to the trash folder and back.
 *
 * An upload is stored without its metadata (GPS included) and without loss:
 * a JPEG or WebP keeps its image data byte for byte, a PNG is re-encoded and
 * checked pixel for pixel. A clashing name gets a suffix, never an overwrite;
 * a name whose image is in the trash counts as taken, since undo needs it.
 *
 * Nothing is deleted: removing a map moves its image to
 * `.local-atlas/editor-trash/`, and files there go after 30 days. (ADR-0005
 * emptied it when the editor opens; a reload right after a delete would then
 * lose an uncommitted map for good.)
 *
 * The lists show small previews. Those are made when asked for, kept in memory
 * and never written anywhere.
 */
import fs from "node:fs";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { DEVICE, noteEntry } from "../../../src/atlas/content/noteSource";
import { readNote } from "../../../src/atlas/content/readNote";
import { contentFilter } from "../../../src/atlas/content/scanContentFolder";
import {
  checkSourceTexts,
  isSafeWorldId,
  readMapImagePath,
} from "../../../src/atlas/content/v2SourceSet";
import { pictureUses } from "../../../src/editor/model/pictures";
import type { DevRoute, DevRouteReply } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { stripJpegMetadata } from "../jpegMetadata";
import { readContentFiles } from "../readContentFiles";
import { stripWebpMetadata } from "../webpMetadata";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  nameIsTaken,
  readEditorConfig,
  readSourceFiles,
  removeEmptyFolders,
  type EditorConfig,
} from "./contentRoot";

export const MAP_IMAGE_LIMIT_BYTES = 256 * 1024 * 1024;
export const TRASH_DIR = ".local-atlas/editor-trash";
const TRASH_DAYS = 30;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const refuse = (why: string) => new EditorRouteError(400, "ImageRefused", why);

interface CleanImage {
  bytes: Buffer;
  ext: "png" | "jpg" | "webp";
  width: number;
  height: number;
}

/** The image as it will be stored. The bytes decide the format, not the name. */
export async function cleanMapImage(buf: Buffer): Promise<CleanImage> {
  let meta: Metadata;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    throw refuse("that file isn't an image this editor can read (use PNG, JPEG or WebP)");
  }
  const { format, width, height } = meta;
  if (!width || !height) throw refuse("that image has no size");
  if ((meta.pages ?? 1) > 1) throw refuse("an animated image can't be used");
  let bytes: Buffer;
  if (format === "jpeg" || format === "webp") {
    const r = format === "jpeg" ? stripJpegMetadata(buf) : stripWebpMetadata(buf);
    if (r.ok === false) {
      throw refuse(
        r.code === "rotated"
          ? "this image is stored sideways: rotate it in an image editor, save it, then add it"
          : r.reason,
      );
    }
    bytes = Buffer.from(r.bytes);
  } else if (format === "png") {
    bytes = await sharp(buf).png({ compressionLevel: 9 }).toBuffer();
    const raw = (b: Buffer) => sharp(b).ensureAlpha().raw({ depth: "ushort" }).toBuffer();
    if (!(await raw(buf)).equals(await raw(bytes))) {
      throw refuse("this PNG can't be stored without changing its pixels; save it as 8-bit RGB");
    }
  } else {
    throw refuse(`an image must be PNG, JPEG or WebP, not ${format ?? "this format"}`);
  }
  const left = await sharp(bytes).metadata();
  if (left.exif || left.xmp || left.iptc) {
    throw new EditorRouteError(500, "ImageRefused", "metadata survived; nothing was saved");
  }
  return { bytes, ext: format === "jpeg" ? "jpg" : format, width, height };
}

/** `Old Map (2).PNG` -> `old-map-2`. */
function imageStem(name: string): string {
  const stem = name
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  if (!stem) return "map";
  return DEVICE.test(stem) ? `${stem}-map` : stem;
}

/** Whether an image with this name is in the trash: undo may still bring it back there. */
function nameInTrash(root: string, world: string, file: string): boolean {
  const dir = path.join(root, TRASH_DIR);
  if (!fs.existsSync(dir)) return false;
  return fs
    .readdirSync(dir)
    .some((f) => /^[0-9a-f]{64}-/.test(f) && f.slice(65) === `${world}-${file}`);
}

export async function handleUpload(
  root: string,
  world: string,
  name: string,
  buf: Buffer,
): Promise<DevRouteReply> {
  if (!isSafeWorldId(world)) throw new EditorRouteError(403, "PathRefused", "unknown world");
  const { contentRoot } = readEditorConfig(root);
  const image = await cleanMapImage(buf);
  const stem = imageStem(name);
  for (let n = 1; ; n++) {
    const file = `${stem}${n === 1 ? "" : `-${n}`}.${image.ext}`;
    if (nameInTrash(root, world, file)) continue;
    const rel = `${world}/_atlas/images/${file}`;
    if (nameIsTaken(contentRoot, rel)) continue;
    const abs = insideRoot(contentRoot, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    try {
      fs.writeFileSync(abs, image.bytes, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw e;
    }
    return {
      status: 200,
      json: {
        path: rel,
        src: `images/${file}`,
        hash: hashOf(image.bytes),
        width: image.width,
        height: image.height,
        bytes: image.bytes.length,
      },
    };
  }
}

/** Keep a new note that was undone, for as long as an image. Not in `archive/`: its name isn't a secret. */
export function trashNote(root: string, rel: string, text: string): void {
  const dir = path.join(root, TRASH_DIR);
  fs.mkdirSync(dir, { recursive: true });
  pruneTrash(dir);
  const hex = hashOf(text).slice("sha256:".length);
  fs.writeFileSync(path.join(dir, `${hex}-${rel.replaceAll("/", "-")}`), text, "utf8");
}

function pruneTrash(dir: string): void {
  if (!fs.existsSync(dir)) return;
  const before = Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000;
  for (const f of fs.readdirSync(dir)) {
    const abs = path.join(dir, f);
    if (fs.statSync(abs).mtimeMs < before) fs.rmSync(abs, { force: true });
  }
}

/** Refuse when a note the build reads or a map, as saved, uses the image. */
function refuseUsed(cfg: EditorConfig, at: { world: string; file: string }): void {
  const inUse = (what: string) =>
    new EditorRouteError(422, "InUse", `${at.file} is still used by ${what}. Take it out first.`);
  const check = checkSourceTexts(readSourceFiles(cfg.contentRoot));
  if (check.ok === false) {
    const why = "the atlas files have a mistake, so what uses it can't be checked";
    throw new EditorRouteError(422, "InUse", `${at.file} wasn't deleted: ${why}.`);
  }
  const reads = contentFilter(cfg);
  const notes = readContentFiles(cfg.contentRoot, cfg.contentRoot)
    .filter((f) => reads(f.contentPath))
    .map((f) => ({ ...f, note: readNote(f.raw, f.contentPath) }));
  // Its properties can't be read, so its pictures aren't known.
  const broken = notes.find((f) => f.note.parseError !== undefined && f.raw.includes(at.file));
  if (broken) throw inUse(broken.contentPath);
  const uses = pictureUses(
    check.set.worlds.get(at.world),
    notes.map((f) => noteEntry(f.note, f.contentPath, false)),
  )(`images/${at.file}`);
  if (uses.length > 0) throw inUse(uses.map((u) => u.name).join(", "));
}

/**
 * Move `path` to the trash, or back with `restore`. The hash says which image
 * is meant. `ifUnused`: only when nothing uses it.
 */
export async function handleTrash(root: string, body: unknown): Promise<DevRouteReply> {
  const { path: rel, hash, restore, ifUnused } = (body ?? {}) as Record<string, unknown>;
  const at = typeof rel === "string" ? readMapImagePath(rel) : null;
  if (!at || typeof rel !== "string") {
    throw new EditorRouteError(403, "PathRefused", "that isn't a map image");
  }
  const hex = typeof hash === "string" ? /^sha256:([0-9a-f]{64})$/.exec(hash)?.[1] : undefined;
  if (!hex) throw new EditorRouteError(400, "InvalidBody", "hash is missing");
  const cfg = readEditorConfig(root);
  const { contentRoot } = cfg;
  const abs = insideRoot(contentRoot, rel);
  const dir = path.join(root, TRASH_DIR);
  const trashed = path.join(dir, `${hex}-${at.world}-${at.file}`);
  const [from, to] = restore === true ? [trashed, abs] : [abs, trashed];
  const matches = (f: string) => fs.existsSync(f) && hashOf(fs.readFileSync(f)) === hash;
  // Already where it should be: a retried save.
  if (!fs.existsSync(from) && matches(to)) return { status: 200, json: { ok: true } };
  if (!matches(from)) {
    throw new EditorRouteError(409, "Conflict", `${at.file} is gone or changed`, { paths: [rel] });
  }
  if (restore === true && fs.existsSync(to)) {
    throw new EditorRouteError(409, "Conflict", `${at.file} exists again`, { paths: [rel] });
  }
  if (ifUnused === true && restore !== true) refuseUsed(cfg, at);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  // Never on a restore: the image being brought back may be an old one.
  if (restore !== true) pruneTrash(dir);
  fs.copyFileSync(from, to);
  const today = new Date();
  fs.utimesSync(to, today, today);
  fs.rmSync(from);
  if (restore !== true) removeEmptyFolders(contentRoot, rel);
  return { status: 200, json: { ok: true } };
}

const SMALL_PX = 256;
const SMALL_KEPT = 400;
/** The previews made since the server started, the oldest first. */
const previews = new Map<string, Buffer>();

/** A small WebP of an image, or null when none can be made. */
async function smallImage(abs: string): Promise<Buffer | null> {
  const { mtimeMs, size } = fs.statSync(abs);
  const key = `${abs} ${mtimeMs} ${size}`;
  const kept = previews.get(key);
  if (kept) return kept;
  try {
    // The bytes, not the path: given a path, sharp keeps the file open and Windows then can't delete it.
    const bytes = await sharp(fs.readFileSync(abs))
      .resize(SMALL_PX, SMALL_PX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    previews.set(key, bytes);
    if (previews.size > SMALL_KEPT) previews.delete(previews.keys().next().value!);
    return bytes;
  } catch {
    return null;
  }
}

export const imageRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.image,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const rel = url.searchParams.get("path") ?? "";
      const at = readMapImagePath(rel);
      if (!at) throw new EditorRouteError(403, "PathRefused", "that isn't a map image");
      const abs = insideRoot(readEditorConfig(root).contentRoot, rel);
      if (!fs.existsSync(abs)) throw new EditorRouteError(404, "NotFound", `${rel} is missing`);
      const small = url.searchParams.has("small") ? await smallImage(abs) : null;
      return {
        status: 200,
        bytes: small ?? fs.readFileSync(abs),
        headers: {
          "Content-Type": small ? TYPES.webp : TYPES[at.file.slice(at.file.lastIndexOf(".") + 1)],
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
        },
      };
    }),
};

export const uploadRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.image,
  takesBuildLock: true,
  body: { kind: "binary", maxBytes: MAP_IMAGE_LIMIT_BYTES },
  handle: ({ root, url, body }) =>
    editorReply(() =>
      handleUpload(
        root,
        url.searchParams.get("world") ?? "",
        url.searchParams.get("name") ?? "",
        body as Buffer,
      ),
    ),
};

export const trashRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.imageTrash,
  takesBuildLock: true,
  body: { maxBytes: 64 * 1024 },
  handle: ({ root, body }) => editorReply(() => handleTrash(root, body)),
};
