/**
 * The canvas's wheel zoom (P-06): Leaflet's ScrollWheelZoom with the canvas's
 * speed (`canvasMotion.ts`). The platform factor is Leaflet's own, which
 * Leaflet fixes when it loads, so it is computed once here at load too.
 * `wheelPxPerZoomLevel` undoes it for pixel-mode wheels; line- and page-mode
 * deltas, which Leaflet never divides by it, are scaled per event by
 * `canvasWheelDeltaScale`, so every wheel notch zooms the same.
 *
 * The canvas turns Leaflet's own handler off (`scrollWheelZoom={false}`) and
 * `useCanvasWheelZoom` runs this one in its place. With motion on, a batch does not start
 * Leaflet's zoom transition but adds to one running movement (`wheelGlide.ts`, R-123).
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import {
  canvasWheelDeltaScale,
  canvasWheelPxPerZoomLevel,
  leafletWheelPxFactor,
  wheelBatchZoom,
} from "./canvasMotion";
import { WheelGlide, type WheelGlideHooks } from "./wheelGlide";

/** Leaflet's `wheelPxFactor` on this device, as Leaflet computed it at load. */
export const WHEEL_PX_FACTOR = leafletWheelPxFactor(
  L.Browser as { linux?: boolean; chrome?: boolean; mac?: boolean },
  typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
);

/** The canvas's `wheelPxPerZoomLevel` (MapContainer option). */
export const CANVAS_WHEEL_PX_PER_ZOOM_LEVEL = canvasWheelPxPerZoomLevel(WHEEL_PX_FACTOR);

type WheelHandler = L.Handler & {
  _map: L.Map;
  _startTime: number | null;
  _lastMousePos: L.Point;
  _performZoom(): void;
  /** Set by `useCanvasWheelZoom`. */
  glide?: WheelGlide;
  _delta: number;
  _onWheelScroll(e: WheelEvent): void;
};
type WheelHandlerClass = new (map: L.Map) => WheelHandler;

const Base = (L.Map as unknown as { ScrollWheelZoom: WheelHandlerClass & typeof L.Handler })
  .ScrollWheelZoom;

/**
 * ScrollWheelZoom with line- and page-mode deltas scaled. Leaflet adds each
 * event's delta to `_delta` and zooms on the batch 40 ms later; this scales
 * the part the event added. Legacy EdgeHTML reads `wheelDeltaY`, unscaled.
 */
export const CanvasScrollWheelZoom = (
  Base as unknown as { extend(props: object): WheelHandlerClass }
).extend({
  _onWheelScroll(this: WheelHandler, e: WheelEvent) {
    const before = this._delta;
    (Base.prototype as WheelHandler)._onWheelScroll.call(this, e);
    if ((L.Browser as { edge?: boolean }).edge) return;
    const scale = canvasWheelDeltaScale(e.deltaMode, WHEEL_PX_FACTOR);
    if (scale !== 1) this._delta = before + (this._delta - before) * scale;
  },
  _performZoom(this: WheelHandler) {
    if (!this.glide || !this._map.options.zoomAnimation) {
      return (Base.prototype as WheelHandler)._performZoom.call(this);
    }
    const levels = wheelBatchZoom(this._delta, this._map.options.wheelPxPerZoomLevel ?? 60);
    this._delta = 0;
    this._startTime = null;
    this.glide.add(levels, this._lastMousePos);
  },
});

type Limited = L.Map & { _limitZoom(zoom: number): number };

/** Runs the canvas's wheel zoom on the map (a real Leaflet map only). */
export function useCanvasWheelZoom(hooks: WheelGlideHooks = {}) {
  const map = useMap();
  const latest = useRef(hooks);
  useEffect(() => {
    latest.current = hooks;
  });
  useEffect(() => {
    if (!(map instanceof L.Map)) return;
    const handler = new CanvasScrollWheelZoom(map);
    const glide = new WheelGlide(map, {
      crossed: (at, direction) => latest.current.crossed?.(at, direction) ?? false,
      resumed: () => latest.current.resumed?.(),
    });
    handler.glide = glide;
    handler.enable();
    // Leaflet holds the zoom to the limit but not the centre with it, so a double-click at the
    // limit moved the map (R-125).
    map.setZoomAround = (at, zoom, options) =>
      L.Map.prototype.setZoomAround.call(map, at, (map as Limited)._limitZoom(zoom), options);
    return () => {
      map.setZoomAround = L.Map.prototype.setZoomAround;
      handler.disable();
      glide.destroy();
    };
  }, [map]);
}
