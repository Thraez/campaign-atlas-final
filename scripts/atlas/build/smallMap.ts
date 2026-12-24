/**
 * Stage: the small copy of a world map (R-91). The ocean shows every world at
 * once, a hand's width each; players' phones fetched each one's whole picture
 * for that. The copy is for that view, and stands in while the whole one loads.
 *
 * It is made from the picture as it ships, so after the fog is painted out and
 * the metadata left out, never from the DM's file. A fogged one has the fog
 * painted out again at its own size: shrinking mixes neighbouring pixels, and
 * no pixel whose centre is under fog may show anything (`check-fog-safety`,
 * which reads the copy as it reads the whole picture).
 */
import sharp from "sharp";
import { SMALL_MAP_SIDE, SMALL_MAP_WEBP_OPTIONS } from "../../../src/atlas/assets/imageEncoding";
import type { FogOverlay } from "../../../src/atlas/content/schema";
import { redactLayer, type LayerRect, type MapSize } from "../redactFogMap";

/** Null when there is nothing to gain: a small picture, or one that is light already. */
export async function smallMapCopy(
  shipped: Buffer,
  fogged?: { fog: FogOverlay; map: MapSize; layer: LayerRect },
): Promise<Buffer | null> {
  let small: Buffer;
  try {
    const { width = 0, height = 0 } = await sharp(shipped).metadata();
    if (Math.max(width, height) <= SMALL_MAP_SIDE) return null;
    const shrunk = sharp(shipped).resize(SMALL_MAP_SIDE, SMALL_MAP_SIDE, { fit: "inside" });
    if (fogged) {
      // The edge is soft already; hard here, or it would grow with the shrinking.
      const fog = { ...fogged.fog, featherPx: 0 };
      small = await redactLayer(await shrunk.png().toBuffer(), fogged.map, fog, fogged.layer);
    } else {
      small = await shrunk.webp(SMALL_MAP_WEBP_OPTIONS).toBuffer();
    }
  } catch {
    return null; // a picture sharp can't read ships without a copy
  }
  return small.length * 2 <= shipped.length ? small : null;
}
