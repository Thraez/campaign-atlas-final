// Shared image-encoding policy: the single answer to "what format does a
// published image take, and what is it called".
//
// This module exists because the encode rules used to be duplicated. The
// editor's image picker (scripts/vite-plugin-atlas-save.ts, asset-binary) and
// the vault-import embed copier (handleVaultImageCopyRequest) each re-encoded
// images to strip metadata, and each independently kept the source format —
// so a 2.3 MB painted PNG stayed a 2.3 MB PNG on both paths. Fixing one would
// have left the other shipping the same bloat.
//
// Kept free of node built-ins (no fs/path), like its neighbour assetSize.ts,
// so the Node scripts and the browser-bundled editor can both import it and
// agree on the target name before a byte is written. `slugify` is a pure
// sibling module and safe on both sides.
import { slugify } from "../content/slugify";

/** WebP quality for converted stills. Visually lossless on painted art. */
export const WEBP_QUALITY = 82;

/**
 * Quality for re-encoding a JPEG or WebP kept in its own format (the metadata
 * strip). Higher than WEBP_QUALITY because the source is already lossy and
 * this pass adds a second generation of loss.
 */
export const REENCODE_QUALITY = 85;

/**
 * Ceiling on the width of a published image, applied `withoutEnlargement` so
 * smaller art is never upscaled. Portraits display at roughly 500px, so this
 * comfortably covers 2x displays; it is a guard against a future 4000px drop
 * bloating the player payload, not a resize of the art we have today.
 */
export const MAX_IMAGE_WIDTH = 1600;

/**
 * Sharp WebP options for a map. Maps are never lossy re-encoded: fog redaction
 * and map labels both smear under a lossy encode. `maps:optimize` and the save
 * pipeline's map branch both encode through scripts/atlas/mapWebp.ts, which
 * uses exactly this. Maps are never resized either; MAX_IMAGE_WIDTH is for
 * portraits, not cartography.
 *
 * libwebp rewrites the RGB under fully transparent pixels unless it is told
 * `exact`. These options don't, so mapWebp.ts checks every pixel and refuses a
 * map that wouldn't survive.
 */
export const MAP_WEBP_OPTIONS = { lossless: true } as const;

/**
 * A map blended into the sea (R-122), and the sea's own colour: lossless, with
 * transparency, and with nothing under the pixels that don't show, as the
 * engine left them. The names give the format; what ships is called by its hash.
 */
export const BLENDED_MAP_WEBP_OPTIONS = { lossless: true, exact: true } as const;
/** The longest side a WebP can have. */
export const WEBP_MAX_SIDE = 16383;
/** A blended map with fog, which stays a PNG: the fog scan reads no other. */
export const BLENDED_FOG_PNG_OPTIONS = { adaptiveFiltering: true } as const;
export const BLENDED_MAP_NAME = "blended.webp";
export const SEA_TINT_NAME = "sea.webp";
export const SEA_GRAIN_NAME = "grain.webp";

/**
 * The small copy of a map, for when it shows small on the one round it (R-91): how long its
 * longest side can be, in pixels. A picture no longer than its copy would be has none, and the
 * player's map loads the whole picture once it is shown larger than the copy. So the copy may be
 * lossy: nobody reads a map from it, and it is not the map's picture anywhere else.
 */
export const SMALL_MAP_SIDES = { usual: 1024, large: 2048 } as const;

/**
 * The longest side of a layer's small copy: 2048 for a picture longer than that, else 1024. The
 * build and the player's map both ask here, with what `atlas.json` says of the layer, so they
 * can't differ. Where that says too little of the picture (an older atlas), the answer is the
 * lesser: the whole picture then loads a little early, and never too late.
 */
export function smallMapSide(layer: { width: number; height: number; pxWidth?: number }): number {
  const px = (layer.pxWidth ?? layer.width) * Math.max(1, layer.height / layer.width);
  return px > SMALL_MAP_SIDES.large ? SMALL_MAP_SIDES.large : SMALL_MAP_SIDES.usual;
}
export const SMALL_MAP_WEBP_OPTIONS = { quality: WEBP_QUALITY } as const;
/** How the colours of a fogged copy are chosen, which stays a PNG (R-108). */
export const SMALL_FOG_PNG_OPTIONS = { palette: true, quality: 60 } as const;

/**
 * Whether `maps:optimize` turns a map of this format into a lossless WebP twin.
 *
 * Only PNG, the one lossless source format WebP can hold exactly (8-bit;
 * 16-bit PNGs are the caller's to check). Every other format is left as is;
 * see `mapKeepReason`.
 */
export function shouldConvertMapToWebp(mimeOrExt: string): boolean {
  return normalizeFormat(mimeOrExt) === "png";
}

/**
 * Why a map of this format is published as is, or null when it is a PNG that
 * `maps:optimize` converts. Never re-encode any of these:
 *   - JPG is already lossy: a lossy re-encode adds a second generation of loss,
 *     and a lossless one only makes it bigger;
 *   - WebP is already the target;
 *   - GIF may be animated, and a WebP twin would flatten it to one frame;
 *   - anything else (SVG, unknown) is not ours to guess at.
 */
export function mapKeepReason(mimeOrExt: string): string | null {
  const format = normalizeFormat(mimeOrExt);
  if (format === "png") return null;
  if (format === "jpg" || format === "jpeg") return "JPG map, already lossy; published as is";
  if (format === "webp") return "already WebP";
  if (format === "gif") return "GIF map, may be animated; published as is";
  return `not a raster format maps:optimize converts (${format || "no extension"})`;
}

/** Whether a mime type or extension names a JPEG (`jpg` and `jpeg` alike). */
export function isJpegFormat(mimeOrExt: string): boolean {
  const format = normalizeFormat(mimeOrExt);
  return format === "jpg" || format === "jpeg";
}

/** The normalised format of a file name's extension: "Region.PNG" → "png". */
export function formatOfFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : normalizeFormat(name.slice(dot));
}

/** Formats worth converting: lossless/legacy stills that WebP shrinks hard. */
const CONVERTIBLE = new Set(["png", "jpeg", "jpg"]);

/**
 * Reduce ".PNG", "png" or "image/png" to a bare lowercase subtype.
 * Anything with parameters or structure we don't recognise falls through as-is
 * and simply won't match CONVERTIBLE.
 */
export function normalizeFormat(mimeOrExt: string): string {
  const s = mimeOrExt.trim().toLowerCase();
  if (!s) return "";
  const withoutPrefix = s.startsWith("image/") ? s.slice("image/".length) : s;
  return withoutPrefix.startsWith(".") ? withoutPrefix.slice(1) : withoutPrefix;
}

/**
 * Whether an image of this format should be published as WebP.
 *
 * Deliberately false for two cases:
 *   - GIF, because sharp would flatten a multi-frame image to one still frame;
 *   - WebP, which is already the target.
 * Unknown formats are false too — we convert what we understand, never guess.
 */
export function shouldConvertToWebp(mimeOrExt: string): boolean {
  return CONVERTIBLE.has(normalizeFormat(mimeOrExt));
}

/** The same filename with a `.webp` extension. Dots inside the stem survive. */
export function webpTargetName(name: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot === -1 ? name : name.slice(0, dot);
  return `${stem}.webp`;
}

/**
 * `name` with `-n` before the extension, for the n-th image wanting the same
 * name (`corven-1.webp` → `corven-1-2.webp`). n = 1 is the name itself.
 */
export function suffixedName(name: string, n: number): string {
  if (n === 1) return name;
  const dot = name.lastIndexOf(".");
  return dot === -1 ? `${name}-${n}` : `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
}

/**
 * On-disk name for an image added through the editor's picker.
 *
 * The client decides this *before* the save batch is built, which makes the
 * filename the single instruction the server acts on — the name and the bytes
 * can never disagree. Sibling of `vaultImageTargetName`; between them they
 * cover every way an image enters the atlas.
 *
 * `mimeType` is the primary signal because it is what the server sees in the
 * data URL. Browsers sometimes report an empty `File.type` on a drag-and-drop,
 * so the extension is the fallback rather than silently keeping PNG.
 */
export function editorImageTargetName(fileName: string, mimeType: string): string {
  const dot = fileName.lastIndexOf(".");
  const ext = dot === -1 ? "" : fileName.slice(dot).toLowerCase();
  const stem = dot === -1 ? fileName : fileName.slice(0, dot);
  const base = `${slugify(stem) || "image"}${ext}`;
  return shouldConvertToWebp(mimeType || ext) ? webpTargetName(base) : base;
}
