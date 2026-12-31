/**
 * The shared canvas's camera (R-31): applies an explicit camera from the
 * caller, and reports every settled move back in the view's own pixels.
 * Fitting ("fit") is `FitMapOnOpen`'s job; see AtlasCanvas.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import type { Map, ZoomPanOptions } from "leaflet";
import { useMap } from "react-leaflet";
import type { Point } from "../content/schema";
import { whenMapHasSize } from "../map/whenMapHasSize";
import { fromLatLng, toLatLng } from "./canvasGeometry";
import { GLIDE_SECONDS, runGlide, takeGlide, type GlideControl } from "./canvasMotion";

/** A camera in a view's own pixels (top-left origin) and Leaflet zoom. */
export interface CanvasCameraState {
  center: Point;
  zoom: number;
  /**
   * Asked for by a page that moves the ocean's fit a little, clear of something that lies over it:
   * still the fit, and fitted anew when the screen changes.
   */
  asFit?: true;
}

const near = (a: CanvasCameraState, b: CanvasCameraState) =>
  Math.abs(a.center[0] - b.center[0]) < 0.5 &&
  Math.abs(a.center[1] - b.center[1]) < 0.5 &&
  Math.abs(a.zoom - b.zoom) < 1e-6;

export function CanvasCamera({
  viewKey,
  viewHeight,
  camera,
  onCameraChange,
  onApply,
  reduceMotion,
  glide,
}: {
  /** Changes whenever the view (and so the coordinate space) changes. */
  viewKey: string;
  viewHeight: number;
  /** null: leave the camera alone (the canvas is fitting). A new object is a new request. */
  camera: CanvasCameraState | null;
  onCameraChange?: (camera: CanvasCameraState) => void;
  /** Called just before the canvas moves the map to an explicit camera. */
  onApply?: (map: Map, to: CanvasCameraState, viewChanged: boolean) => void;
  reduceMotion: boolean;
  /** P-06: this commit's glide request, taken by an explicit camera (CanvasGlide). */
  glide?: MutableRefObject<GlideControl>;
}) {
  const map = useMap();
  const reported = useRef<CanvasCameraState | null>(null);
  /** Every camera this canvas has reported: a page may hand one back a few moves later. */
  const own = useRef(new WeakSet<CanvasCameraState>());
  const lastViewKey = useRef(viewKey);
  const onChangeRef = useRef(onCameraChange);
  const onApplyRef = useRef(onApply);
  useEffect(() => {
    onChangeRef.current = onCameraChange;
    onApplyRef.current = onApply;
  });

  useEffect(() => {
    /** Leaflet tells of the move before it tells of the new size: the ocean may yet be fitted anew. */
    let size = map.getSize();
    let held = false;
    let gone = false;
    const update = () => {
      const now = map.getSize();
      if (size.x > 0 && size.y > 0 && (now.x !== size.x || now.y !== size.y)) {
        held = true;
        return;
      }
      held = false;
      const cam = { center: fromLatLng(viewHeight, map.getCenter()), zoom: map.getZoom() };
      reported.current = cam;
      own.current.add(cam);
      onChangeRef.current?.(cam);
    };
    const onResize = () => {
      size = map.getSize();
      // After everyone who hears of the new size: only if none of them has moved the map.
      queueMicrotask(() => {
        if (held && !gone) update();
      });
    };
    // Leaflet fires moveend after every pan and every zoom.
    map.on("moveend", update);
    map.on("resize", onResize);
    return () => {
      gone = true;
      map.off("resize", onResize);
      map.off("moveend", update);
    };
  }, [map, viewKey, viewHeight]);

  const cx = camera?.center[0];
  const cy = camera?.center[1];
  const zoom = camera?.zoom;
  const asFit = camera?.asFit;
  useEffect(() => {
    const viewChanged = lastViewKey.current !== viewKey;
    lastViewKey.current = viewKey;
    if (!camera || cx === undefined || cy === undefined || zoom === undefined) return;
    if (![cx, cy, zoom].every(Number.isFinite)) return;
    const target: CanvasCameraState = { center: [cx, cy], zoom, ...(asFit && { asFit }) };
    // The caller handing back what the canvas reported, however late (R-123), or where it
    // is already: nothing to do. By object, not by value: a caller that asks for a place
    // the canvas was at before makes a camera of its own.
    if (!viewChanged && own.current.has(camera)) return;
    if (!viewChanged && reported.current && near(reported.current, target)) return;
    return whenMapHasSize(map, () => {
      onApplyRef.current?.(map, target, viewChanged);
      const g = takeGlide(glide);
      if (g && glide) {
        // P-06: a crumb or Reset glides (CanvasGlide).
        // Unlike setView, flyTo doesn't hold the zoom to the map's limit.
        const z = Math.min(zoom, map.getMaxZoom());
        runGlide(map, glide, viewHeight, g, () =>
          map.flyTo(toLatLng(viewHeight, target.center), z, { duration: GLIDE_SECONDS }),
        );
        return;
      }
      map.setView(toLatLng(viewHeight, target.center), zoom, {
        animate: !reduceMotion && !viewChanged && !asFit,
        // At the same zoom Leaflet would pan, which is in the old view's pixels.
        ...(viewChanged && map.getZoom?.() === zoom ? { reset: true } : {}),
      } as ZoomPanOptions);
    });
  }, [map, viewKey, viewHeight, camera, cx, cy, zoom, asFit, reduceMotion, glide]);

  return null;
}
