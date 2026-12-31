import type { Map as LeafletMap, Point } from "leaflet";

type ResizableMap = Pick<LeafletMap, "invalidateSize" | "getContainer" | "getSize" | "fire"> & {
  /** Map.Drag; Leaflet's types leave `moving` out. */
  dragging?: object;
};

/**
 * Keep Leaflet's cached size in step with its container for as long as the map
 * lives; returns a cleanup. Leaflet only re-measures on a window resize, so a
 * container that changes width on its own (the viewer's side panel opening or
 * closing) would leave the map drawing, fitting and limiting zoom for the old
 * width. `invalidateSize` fires Leaflet's `resize`, which `OceanZoomLimit`
 * listens to. The place in the middle stays there, or, while a hand drags the map, the ground
 * under the hand. Leaflet takes 1 px more on an odd width or height without a word, as it moves
 * nothing; this tells of it, too. A no-op where `ResizeObserver` is missing.
 *
 * Player-safe: no editor imports.
 */
export function keepMapSized(map: ResizableMap): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver(() => {
    const oldSize = map.getSize();
    const pan = !(map.dragging as { moving?: () => boolean } | undefined)?.moving?.();
    map.invalidateSize({ pan });
    const newSize = map.getSize();
    const half = (size: Point) => size.divideBy(2).round();
    const by = half(oldSize).subtract(half(newSize));
    if (by.x || by.y) {
      // A pan on its way draws from where it began: that has moved along with the middle.
      const run = (map as { _panAnim?: { _startPos?: Point } })._panAnim;
      if (pan && run?._startPos) run._startPos = run._startPos.subtract(by);
    } else if (!newSize.equals(oldSize)) map.fire("resize", { oldSize, newSize });
  });
  observer.observe(map.getContainer());
  return () => observer.disconnect();
}
