/**
 * One pinch right after another (R-123). When the fingers lift, Leaflet runs its zoom transition
 * to the nearest whole zoom, a quarter of a second in which it hears no new pinch. The canvas
 * has no whole zooms, so that transition goes nowhere and the next pinch of a player who
 * zooms on was lost. Here a pinch ends as it does without motion: at once, where it is.
 *
 * Ending so, Leaflet says `zoomend` only if the last bit changed the zoom, which it mostly has
 * not: the pinch is drawn as it goes. What waits for a zoom's end (names, the scale bar, the
 * ocean's settling) would not hear of it, so here a pinch that has zoomed always says so.
 *
 * Fingers mostly move as they pinch, so the ground that stayed put on screen is not the ground
 * under them. The zoom handoff asks here for that (`pinchedGround`).
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";

type Pinch = L.Handler & {
  _onTouchEnd(e: TouchEvent): void;
  _startZoom: number;
  _pinchStartLatLng?: L.LatLng;
};
type Ending = L.Map & { _moveEnd?: (zoomChanged: boolean) => L.Map };

const ending = new WeakMap<L.Map, L.LatLng>();

/**
 * The ground under the middle of the fingers, which Leaflet keeps there all through a pinch.
 * Known only while the pinch ends, so no later zoom can take it for its own.
 */
export const pinchedGround = (map: L.Map): L.LatLng | undefined => ending.get(map);

/** Returns what undoes it. */
export function endPinchAtOnce(map: L.Map, pinch: L.Handler): () => void {
  const handler = pinch as Pinch;
  const end = handler._onTouchEnd;
  handler._onTouchEnd = function (e) {
    const { zoomAnimation } = map.options;
    map.options.zoomAnimation = false;
    const patched = map as Ending;
    // On the map itself for this one end; without it, Leaflet's own is there again.
    patched._moveEnd = (zoomChanged) => {
      delete patched._moveEnd;
      return patched._moveEnd!(zoomChanged || map.getZoom() !== this._startZoom);
    };
    if (this._pinchStartLatLng) ending.set(map, this._pinchStartLatLng);
    try {
      end.call(this, e);
    } finally {
      ending.delete(map);
      delete patched._moveEnd;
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
