/** The widest picture worth expecting: beyond it a phone can't hold one. */
const SHARPEST_PX = 8192;

/**
 * How close to come when a link, Wander or a search lands on a spot: a map's
 * own size (zoom 0), or less on a map measured in far more units than any
 * picture has pixels, where zoom 0 would show one blurred corner of it.
 */
export function arrivalZoom(map: { width: number; height: number } | undefined): number {
  if (!map) return 0;
  // Twice a picture's own pixels still looks drawn; more is a blur.
  return Math.min(0, Math.log2(SHARPEST_PX / Math.max(map.width, map.height, 1)) + 1);
}
