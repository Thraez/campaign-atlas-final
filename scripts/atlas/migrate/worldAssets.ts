/**
 * The switchover's file moves (R-67): every map image, note picture and sound
 * file v1 reads from `public/`, copied to where v2 reads it, its world's own
 * `_atlas/` folder (ADR-0003):
 *
 *   atlas/assets/maps/x.webp       -> images/x.webp
 *   atlas/assets/images/x.webp     -> images/x.webp
 *   atlas/assets/portraits/x.webp  -> images/portraits/x.webp (handouts, icons
 *                                     and locations alike)
 *   atlas/assets/audio/x.ogg       -> audio/x.ogg
 *
 * Notes keep their text: `noteImagePath` reads both ways of writing a picture.
 * Metadata (GPS and the like) is removed without touching the pixels, as the
 * editor does on upload. Nothing is overwritten and nothing is guessed: two
 * different files that would get one name are refused, both named.
 */
import fs from "node:fs";
import path from "node:path";
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import { parseFrontmatter } from "../../../src/atlas/content/frontmatter";
import { extractImageEmbedFilenames } from "../../../src/atlas/content/renderEntityMarkdown";
import { readMapImagePath } from "../../../src/atlas/content/v2SourceSet";
import { noteImagePath } from "../build/noteImages";
import { IMAGE_EXTENSIONS, isExternalUrl, normalizeRefPath } from "../assetRefs";
import { AUDIO_EXT, HASHED_NAME } from "../hashAudioAssets";
import { stripJpegMetadata } from "../jpegMetadata";
import { stripPngMetadata } from "../pngMetadata";
import { stripWebpMetadata } from "../webpMetadata";

const V1_ASSETS = "atlas/assets";

/** A v1 asset path under `public/`, or null for a URL, an absolute path or one with `..`. */
export function localAsset(src: string | undefined): string | null {
  const rel = src ? normalizeRefPath(src) : null;
  if (!rel || /^[a-z][a-z0-9+.-]*:/i.test(rel) || rel.split("/").includes("..")) return null;
  return rel;
}

/** Where a v1 asset goes in its world's `_atlas/` folder; null when it has no place there. */
export function v2AssetPath(src: string): string | null {
  const rel = localAsset(src);
  if (!rel) return null;
  const audio = /^(?:atlas\/)?assets\/audio\/(.+)$/.exec(rel);
  if (audio) return `audio/${audio[1]}`;
  const image = noteImagePath(rel);
  return image.startsWith("images/") ? image : null;
}

/** The v1 paths a file in a v2 `_atlas/` folder may have come from, likeliest first. */
export function v1AssetPaths(rel: string): string[] {
  if (rel.startsWith("audio/")) return [`${V1_ASSETS}/${rel}`];
  const sub = /^images\/((?:portraits|handouts|icons|locations)\/.+)$/.exec(rel);
  if (sub) return [`${V1_ASSETS}/${sub[1]}`, `${V1_ASSETS}/${rel}`];
  if (!rel.startsWith("images/")) return [];
  return [`${V1_ASSETS}/maps/${rel.slice("images/".length)}`, `${V1_ASSETS}/${rel}`];
}

/** An image without its metadata (the same bytes when it has none), or why it can't be. */
export function withoutMetadata(
  bytes: Buffer,
  name: string,
): { ok: true; bytes: Buffer } | { ok: false; reason: string } {
  switch (path.extname(name).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return stripJpegMetadata(bytes);
    case ".webp":
      return stripWebpMetadata(bytes);
    case ".png":
      return stripPngMetadata(bytes);
    default:
      return { ok: true, bytes };
  }
}

/** A file under `public/`, or null. The name must match in letter case too: the site is built on Linux. */
export function readPublicFile(publicDir: string | undefined, rel: string): Buffer | null {
  if (!publicDir) return null;
  const abs = path.join(publicDir, rel);
  const dir = path.dirname(abs);
  if (!fs.existsSync(dir) || !fs.readdirSync(dir).includes(path.basename(abs))) return null;
  return fs.statSync(abs).isFile() ? fs.readFileSync(abs) : null;
}

export interface NotePictures {
  /** Local pictures, as written: `atlas.images`, then every `![[embed]]` in the file. */
  images: string[];
  /** Those of `images` players see when the note is theirs: none in a DM-only part. */
  shown: ReadonlySet<string>;
  /** Markdown or HTML images of a local file: v2 has no copy of those (R-17). */
  unsupported: string[];
}

/** Every picture a note names, DM-only parts and secrets included. */
export function notePictures(raw: string): NotePictures {
  const { data, content } = parseFrontmatter(raw);
  const atlas = data.atlas as { images?: unknown } | null | undefined;
  const listed = [atlas?.images].flat().filter((x): x is string => typeof x === "string");
  const embedded = (text: string) =>
    extractImageEmbedFilenames(text).map((f) => `${V1_ASSETS}/images/${f}`);
  const embeds = embedded(raw);
  const shown = new Set([...listed, ...embedded(stripDmBlocks(content).text)]);
  const unsupported = [
    ...content.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g),
    ...content.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)/gi),
  ].map((m) => m[1]);
  const local = (s: string) => s.trim() !== "" && !isExternalUrl(s);
  return {
    images: [...listed, ...embeds].filter(local),
    shown,
    unsupported: unsupported.filter(local),
  };
}

/** Collects one world's files; the plan takes `files` once every reference is in. */
export class WorldAssets {
  /** `images/x.webp` -> its bytes, metadata removed. */
  readonly files = new Map<string, Buffer>();
  readonly refuse: string[] = [];
  readonly warnings: string[] = [];
  /** Lower-cased v2 path (Windows and macOS fold case) -> the v1 file that took it. */
  private readonly taken = new Map<string, { rel: string; to: string; bytes: Buffer }>();
  private readonly used = new Set<string>();

  constructor(
    private readonly publicDir: string | undefined,
    /** A file already in the world's `_atlas/` folder. */
    private readonly existing: (rel: string) => Buffer | undefined,
  ) {}

  /** A map layer's image: its v2 `src`. */
  layer(src: string, where: string): string {
    const to = this.add(src, where, this.refuse);
    if (to && !readMapImagePath(`w/_atlas/${to}`)) {
      this.refuse.push(
        `${where}: "${src}" can't be a map image in v2 (a PNG, JPEG or WebP named with letters, ` +
          `digits, ".", "_" or "-"); rename or convert it first`,
      );
    }
    return to ?? src;
  }

  /** A sound file: its v2 `src`. */
  audio(src: string, where: string): string {
    return this.add(src, where, this.refuse) ?? src;
  }

  /**
   * A note's picture; the note's text stays as it is. One that isn't there
   * stops the migration only when the note ships: a DM note loses nothing.
   */
  picture(src: string, where: string, ships: boolean): void {
    const to = this.add(src, where, ships ? this.refuse : this.warnings);
    if (to && !/\.(png|jpe?g|webp)$/i.test(to)) {
      (ships ? this.refuse : this.warnings).push(
        `${where}: "${src}" must be a PNG, JPEG or WebP before players can see it`,
      );
    }
  }

  /** Copy one file; its v2 path, or null when there is nothing to copy. */
  private add(src: string, where: string, notFound: string[]): string | null {
    if (isExternalUrl(src)) return null;
    const rel = localAsset(src);
    const to = rel && v2AssetPath(rel);
    if (!rel || !to) {
      notFound.push(`${where}: "${src}" is not in public/atlas/assets/, so it can't be moved`);
      return null;
    }
    const raw = readPublicFile(this.publicDir, rel);
    if (!raw) {
      notFound.push(`${where}: "${src}" is not in public/`);
      return null;
    }
    this.used.add(rel);
    const clean = withoutMetadata(raw, rel);
    if (clean.ok === false) {
      this.refuse.push(`${where}: "${src}": ${clean.reason}`);
      return null;
    }
    const { bytes } = clean;
    const first = this.taken.get(to.toLowerCase());
    if (first) {
      if (first.to === to && first.bytes.equals(bytes)) return to;
      this.refuse.push(
        `${where}: "${rel}" and "${first.rel}" would both be ${to}; rename one of them first`,
      );
      return null;
    }
    this.taken.set(to.toLowerCase(), { rel, to, bytes });
    const there = this.existing(to);
    if (!there) this.files.set(to, bytes);
    else if (!there.equals(bytes)) {
      this.refuse.push(`${where}: ${to} already exists in the world's _atlas/ folder`);
    }
    return to;
  }

  /** Pictures and sound files in `public/atlas/assets/` that nothing here names. */
  leftBehind(): string[] {
    const root = this.publicDir ? path.join(this.publicDir, V1_ASSETS) : null;
    if (!root || !fs.existsSync(root)) return [];
    return fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => {
        if (!e.isFile() || HASHED_NAME.test(e.name) || /\.fog\.png$/i.test(e.name)) return false;
        return IMAGE_EXTENSIONS.has(path.extname(e.name).toLowerCase()) || AUDIO_EXT.test(e.name);
      })
      .map((e) => {
        const abs = path.join(e.parentPath, e.name);
        return `${V1_ASSETS}/${path.relative(root, abs).split(path.sep).join("/")}`;
      })
      .filter((rel) => !this.used.has(rel))
      .sort();
  }
}
