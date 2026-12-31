/**
 * Stage: the small copy of a map (R-91). The ocean shows every world at once, a
 * hand's width each, and a map shows the maps inside it the same way (R-123);
 * players' phones fetched each one's whole picture for that. The copy is for
 * that view, and stands in while the whole one loads.
 *
 * It is made from the picture as it ships, so after the fog is painted out and
 * the metadata left out, never from the DM's file. A fogged one has the fog
 * painted out again at its own size: shrinking mixes neighbouring pixels, and
 * no pixel whose centre is under fog may show anything (`check-fog-safety`,
 * which reads the copy as it reads the whole picture).
 *
 * A fogged copy must stay a PNG: WebP, even without loss, puts colour under the
 * fog. With every colour kept, a painted map's copy was some 8 MB, so it keeps
 * few colours (R-108). The whole picture keeps them all.
 */
import sharp from "sharp";
import {
  SMALL_FOG_PNG_OPTIONS,
  SMALL_MAP_WEBP_OPTIONS,
} from "../../../src/atlas/assets/imageEncoding";
import type { FogOverlay } from "../../../src/atlas/content/schema";
import { redactLayer, type LayerRect, type MapSize } from "../redactFogMap";

/**
 * Part of the key of a kept copy, with the options below and its side. Raise it
 * when this file or `redactLayer` changes what a copy looks like.
 */
const COPY_VERSION = 1;
export const SMALL_COPY_KEY = [
  COPY_VERSION,
  SMALL_MAP_WEBP_OPTIONS,
  SMALL_FOG_PNG_OPTIONS,
] as const;

type Fogged = { fog: FogOverlay; map: MapSize; layer: LayerRect };

/** As `makeSmallCopy`; null too for a picture sharp can't read, which ships without a copy. */
export async function smallMapCopy(
  shipped: Buffer,
  side: number,
  fogged?: Fogged,
): Promise<Buffer | null> {
  try {
    return await makeSmallCopy(shipped, side, fogged);
  } catch {
    return null;
  }
}

/**
 * The copy at most `side` long (`smallMapSide`). Null when there is nothing to gain: a small
 * picture, or one that is light already.
 */
export async function makeSmallCopy(
  shipped: Buffer,
  side: number,
  fogged?: Fogged,
): Promise<Buffer | null> {
  let small: Buffer;
  const { width = 0, height = 0 } = await sharp(shipped).metadata();
  if (Math.max(width, height) <= side) return null;
  const shrunk = sharp(shipped).resize(side, side, { fit: "inside" });
  if (fogged) {
    // The edge is soft already; hard here, or it would grow with the shrinking.
    const fog = { ...fogged.fog, featherPx: 0 };
    small = await fewColours(
      await redactLayer(await shrunk.png().toBuffer(), fogged.map, fog, fogged.layer),
    );
  } else {
    small = await shrunk.webp(SMALL_MAP_WEBP_OPTIONS).toBuffer();
  }
  return small.length * 2 <= shipped.length ? small : null;
}

/**
 * The same picture in at most 256 colours, or as it was when that isn't lighter.
 * Only the colours come from the quantiser: how much each pixel shows stays
 * exactly as the redaction left it, and a pixel that shows nothing is zeroed.
 */
async function fewColours(redacted: Buffer): Promise<Buffer> {
  const before = await sharp(redacted).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = before.info;
  const px = await sharp(await sharp(redacted).png(SMALL_FOG_PNG_OPTIONS).toBuffer())
    .ensureAlpha()
    .raw()
    .toBuffer();
  if (px.length !== before.data.length) return redacted;
  for (let a = 3; a < px.length; a += 4) {
    px[a] = before.data[a];
    if (px[a] === 0) px[a - 3] = px[a - 2] = px[a - 1] = 0;
  }
  const light = await sharp(px, { raw: { width, height, channels } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return light.length < redacted.length ? light : redacted;
}
