/**
 * One pinch right after another (R-123). When the fingers lift, Leaflet runs its zoom transition
 * to the nearest whole zoom, a quarter of a second in which it hears no new pinch. The canvas
 * has no whole zooms, so that transition goes nowhere and the next pinch of a player who
 * zooms on was lost. Here a pinch ends as it does without motion: at once, where it is.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";

type Pinch = L.Handler & { _onTouchEnd(e: TouchEvent): void };

/** Returns what undoes it. */
export function endPinchAtOnce(map: L.Map, pinch: L.Handler): () => void {
  const handler = pinch as Pinch;
  const end = handler._onTouchEnd;
  handler._onTouchEnd = function (e) {
    const { zoomAnimation } = map.options;
    map.options.zoomAnimation = false;
    try {
      end.call(this, e);
    } finally {
      map.options.zoomAnimation = zoomAnimation;
    }
  };
  return () => {
    handler._onTouchEnd = end;
  };
}

export function useQuickPinch() {
  const map = useMap();
  useEffect(() => {
    if (!(map instanceof L.Map) || !map.touchZoom) return;
    return endPinchAtOnce(map, map.touchZoom);
  }, [map]);
}
