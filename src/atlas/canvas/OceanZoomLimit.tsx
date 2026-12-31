import type { Map, ZoomPanOptions } from "leaflet";
import { useEffect, useRef, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import type { Point } from "../content/schema";
import { whenMapHasSize } from "../map/whenMapHasSize";
import type { CanvasCameraState } from "./CanvasCamera";
import { fromLatLng, toLatLng } from "./canvasGeometry";
import { GLIDE_SECONDS } from "./canvasMotion";

/**
 * How far below the fit-all zoom the ocean lets the user zoom out. Zero since
 * Q-01: the floor is the ocean fit itself (R-36 had one level below it, so the
 * wheel went past the view first load, the crumb and Reset show).
 */
export const OCEAN_ZOOM_OUT_MARGIN = 0;

/** The canvas's floor for maps; the ocean raises it (`AtlasCanvas` `minZoom`). */
export const CANVAS_MIN_ZOOM = -6;

/** The closest zoom on a map with no `zoom.max` of its own and no picture (`mapDepth`). */
export const CANVAS_MAX_ZOOM = 4;

/** Zooms this close count as the same (the floor and a fit computed from it). */
const SAME_ZOOM = 1e-6;

/** A camera less than this many screen px off the fit's centre is on it. */
const SAME_CENTRE_PX = 1;

/**
 * How long the map must be left alone (no wheel, key, touch or pointer input,
 * no zoom) before a camera at the floor slides to the fit.
 */
export const SETTLE_IDLE_MS = 150;

/** Keys Leaflet's keyboard handler zooms out with. */
const ZOOM_OUT_KEYS = new Set(["-", "_", "Subtract"]);

/**
 * The ocean's minimum zoom: the zoom that fits `fitWidth` x `fitHeight` in
 * `size` (less `OCEAN_ZOOM_OUT_MARGIN`). CRS.Simple: pixels = units * 2^zoom.
 * Never lower than the canvas floor; null when there is nothing to compute from.
 */
export function oceanMinZoom(
  size: { x: number; y: number },
  fitWidth: number,
  fitHeight: number,
): number | null {
  const ratio = Math.min(size.x / fitWidth, size.y / fitHeight);
  const fit = Math.log2(ratio);
  if (!Number.isFinite(fit)) return null;
  return Math.max(CANVAS_MIN_ZOOM, fit - OCEAN_ZOOM_OUT_MARGIN);
}

/**
 * Set the floor without Leaflet's `setMinZoom`, which calls an animated
 * `setZoom(floor)` when the floor rises above the current zoom (a visible
 * bounce). Leaflet's own `getMinZoom` reads `options.minZoom`; `zoomlevelschange`
 * tells the controls. `setView`/`fitBounds` then clamp to it without animation,
 * and a zoom already below the floor is moved to it at once.
 */
function setFloor(map: Map, min: number) {
  map.options.minZoom = min;
  map.fire("zoomlevelschange");
  if (map.getZoom() < min) map.setZoom(min, { animate: false });
}

/**
 * Stops the ocean zooming out past its fit (R-36, Q-01): the floor is
 * `oceanMinZoom`, the same zoom as the ocean fit (`oceanFitBox`) that first
 * load, the Ocean crumb and Reset show, recomputed when the map resizes.
 *
 * One ocean view (Q-01): at the floor the camera is the fit.
 * - Settle when idle: a zoom that ends at the floor off the fit's centre (a
 *   wheel, pinch, keyboard or zoom-button zoom-out, a hand-back clamped to
 *   it, a glide landing there), or a wheel or zoom-out key at the floor, arms
 *   one timer. After `SETTLE_IDLE_MS` with no input the camera slides to the
 *   fit's centre (`GLIDE_SECONDS`; a jump in calm mode). A zoom starting
 *   (the user's, a P-06 glide, a handoff), a drag, a touch or a pointer press
 *   disarms it, and the user's input always wins over a running slide. The
 *   fit, Reset and the crumb land on the fit already, so they don't move.
 * - A resize (the window, a phone's address bar, the side panel) keeps the
 *   place in the middle: the zoom is only raised to a floor that rose above it.
 *   The fit, as long as no one has moved it, is fitted anew, without animation.
 *   Whether it is that is kept (`rest`), not worked out from where the map lies
 *   after the change: a page may have moved the fit clear of its welcome
 *   (`asFit`), and a camera it asked for is no fit, though it lie on it.
 * - The fit itself changes under an open ocean (the editor moved a map, R-96):
 *   a camera below the new floor re-fits, as raising only the zoom about the old
 *   centre could leave every map off screen. Any other camera stays put.
 * These are the canvas's own moves: they clear the user-input flag (`armed`),
 * so they never hand off.
 *
 * A map on the ocean gets the same floor in its own zoom (`outermost`), any other
 * the canvas's; `FitMapOnOpen` lowers it again if a
 * map would not fit above it. Place before `CanvasCamera` (so a handed-over
 * camera is clamped, not bounced) and before `FitMapOnOpen`.
 */
export function OceanZoomLimit({
  ocean,
  fitWidth,
  fitHeight,
  fitCenter,
  viewHeight,
  viewKey,
  reduceMotion = false,
  armed,
  asked,
  onMoved,
  outermost,
}: {
  ocean: boolean;
  fitWidth: number;
  fitHeight: number;
  /** The fit box's centre in the view's pixels; without it the floor is only a floor. */
  fitCenter?: Point;
  viewHeight?: number;
  viewKey: string;
  reduceMotion?: boolean;
  /** ZoomHandoff's user-input flag, cleared before this moves the map. */
  armed?: MutableRefObject<boolean>;
  /** The camera the page has asked for; cleared once the map is there. */
  asked?: MutableRefObject<CanvasCameraState | null>;
  /** The ocean has left its fit, for any reason but a change of the screen's size or of the fit. */
  onMoved?: () => void;
  /** In a map: the ocean's floor in the map's own zoom, for a screen of this size (R-123). */
  outermost?: (size: { x: number; y: number }) => number;
}) {
  const map = useMap();
  const cx = fitCenter?.[0];
  const cy = fitCenter?.[1];
  /** The view whose floor was set last. The same one again: only its fit changed. */
  const floorFor = useRef<string | null>(null);
  /** Where the ocean came to rest last, and whether that is the fit no one has moved. */
  const rest = useRef<{ camera: CanvasCameraState; fit: boolean } | null>(null);
  const onMovedRef = useRef(onMoved);
  useEffect(() => {
    onMovedRef.current = onMoved;
  });
  useEffect(() => {
    if (!ocean) {
      floorFor.current = rest.current = null;
      if (outermost === undefined) {
        setFloor(map, CANVAS_MIN_ZOOM);
        return;
      }
      const apply = () => setFloor(map, outermost(map.getSize()));
      const cancel = whenMapHasSize(map, () => {
        apply();
        map.on("resize", apply);
      });
      return () => {
        cancel();
        map.off("resize", apply);
      };
    }
    const centre: Point | null =
      cx !== undefined && cy !== undefined && viewHeight !== undefined ? [cx, cy] : null;
    let floor: number | null = null;
    /** The floor is being set: what follows from it is no zoom of the user's. */
    let setting: "first" | "resize" | null = null;
    /** A zoom (the user's, a glide, a handoff's) is running. */
    let zooming = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const atFloor = () => floor !== null && map.getZoom() <= floor + SAME_ZOOM;
    const pxFrom = (c: Point) => {
      const now = fromLatLng(viewHeight!, map.getCenter());
      return Math.hypot(now[0] - c[0], now[1] - c[1]) * 2 ** map.getZoom();
    };
    const offCentre = (c: Point) => pxFrom(c) >= SAME_CENTRE_PX;
    /** Leaflet pans by whole px, so it stops up to one off on each axis. */
    const isAt = (c: CanvasCameraState) =>
      Math.abs(map.getZoom() - c.zoom) <= SAME_ZOOM && pxFrom(c.center) < 2;
    /** The size of the last floor: Leaflet tells of a move by a new size before the size itself. */
    let sized: { x: number; y: number } | null = null;
    /** It is moved off its fit: by a hand, a zoom, or a camera asked for. */
    const taken = () => {
      if (!rest.current?.fit) return;
      rest.current.fit = false;
      onMovedRef.current?.();
    };
    const restHere = (fit: boolean) => {
      if (!fit) taken();
      rest.current = {
        camera: { center: fromLatLng(viewHeight!, map.getCenter()), zoom: map.getZoom() },
        fit,
      };
    };
    const lookWhere = () => {
      const { x, y } = map.getSize();
      if (!centre || setting || !sized || x !== sized.x || y !== sized.y) return;
      const to = asked?.current;
      if (to && isAt(to)) {
        asked!.current = null;
        restHere(!!to.asFit);
      } else if (!rest.current || !isAt(rest.current.camera)) {
        restHere(atFloor() && !offCentre(centre));
      }
    };
    // Map.Drag's `moving()` (not in Leaflet's types, which give a plain Handler).
    const dragging = () =>
      !!(map as unknown as { dragging?: { moving?: () => boolean } }).dragging?.moving?.();
    const slide = (c: Point, animate: boolean) => {
      if (armed) armed.current = false;
      map.panTo(toLatLng(viewHeight!, c), { animate, duration: GLIDE_SECONDS });
    };
    const apply = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      const min = oceanMinZoom(size, fitWidth, fitHeight);
      if (min === null) return;
      const wasFit = floor !== null && !!rest.current?.fit;
      const fitChanged = floor === null && floorFor.current === viewKey;
      setting = floor === null ? "first" : "resize";
      floor = min;
      floorFor.current = viewKey;
      sized = { x: size.x, y: size.y };
      let fitted = false;
      try {
        if (centre && (wasFit || (fitChanged && map.getZoom() < min))) {
          map.options.minZoom = min;
          map.fire("zoomlevelschange");
          if (armed) armed.current = false;
          // Drawn anew: a pan goes by whole px only, and would end beside the centre.
          map.setView(toLatLng(viewHeight!, centre), min, {
            animate: false,
            reset: true,
          } as ZoomPanOptions);
          fitted = true;
          return;
        }
        if (map.getZoom() < min && armed) armed.current = false;
        setFloor(map, min);
      } finally {
        // At first the view's own camera is still to come.
        if (centre && setting === "resize") restHere(fitted);
        else if (centre && fitChanged) restHere(fitted);
        setting = null;
      }
    };
    // Settle when idle: one timer, armed by a zoom ending at the floor or by a
    // wheel or zoom-out key (a wheel-out at the floor makes no zoom at all),
    // disarmed by any other input or a zoom starting. It slides only if the
    // camera is still at the floor, off the fit, and nothing is moving it.
    const disarm = () => clearTimeout(timer);
    const fire = () => {
      if (!centre || !atFloor() || !offCentre(centre) || zooming || dragging()) return;
      slide(centre, !reduceMotion);
    };
    const arm = () => {
      disarm();
      timer = setTimeout(fire, SETTLE_IDLE_MS);
    };
    const onZoomStart = () => {
      zooming = true;
      if (!setting) taken();
      disarm();
    };
    const onDragStart = () => {
      taken();
      disarm();
    };
    // After ZoomHandoff's own zoomend listener, which is attached first.
    const onZoomEnd = () => {
      zooming = false;
      if (setting === "resize" || !centre || !atFloor() || !offCentre(centre)) return;
      if (setting) slide(centre, false);
      else arm();
    };
    // Some zooms end with a moveend only: a glide stopped by a drag
    // (`map._stop()`), a calm-mode pinch that reaches no limit. Like
    // ZoomHandoff's onMoveEnd: no zoom animation running means none is.
    const onMoveEnd = () => {
      if (!(map as unknown as { _animatingZoom?: boolean })._animatingZoom) zooming = false;
      lookWhere();
    };
    const onKey = (e: KeyboardEvent) => {
      if (ZOOM_OUT_KEYS.has(e.key)) arm();
    };
    const start = () => {
      apply();
      // Only now: whenMapHasSize already ran the first sized resize.
      map.on("resize", apply);
    };
    const cancel = whenMapHasSize(map, start);
    const box = map.getContainer();
    map.on("zoomstart", onZoomStart);
    map.on("zoomend", onZoomEnd);
    map.on("moveend", onMoveEnd);
    map.on("dragstart", onDragStart);
    box.addEventListener("wheel", arm, { passive: true });
    box.addEventListener("keydown", onKey);
    box.addEventListener("touchstart", disarm, { passive: true });
    box.addEventListener("pointerdown", disarm);
    return () => {
      cancel();
      disarm();
      map.off("resize", apply);
      map.off("zoomstart", onZoomStart);
      map.off("zoomend", onZoomEnd);
      map.off("moveend", onMoveEnd);
      map.off("dragstart", onDragStart);
      box.removeEventListener("wheel", arm);
      box.removeEventListener("keydown", onKey);
      box.removeEventListener("touchstart", disarm);
      box.removeEventListener("pointerdown", disarm);
    };
  }, [
    map,
    ocean,
    fitWidth,
    fitHeight,
    cx,
    cy,
    viewHeight,
    viewKey,
    reduceMotion,
    armed,
    asked,
    outermost,
  ]);
  return null;
}
