/**
 * The shared canvas's zoom handoff (R-32): after a zoom the user made (wheel,
 * pinch, double-click, keyboard, the zoom buttons) settles, asks the pure
 * `nextView` whether to show another view of the tree, and if so hands the
 * new view and its camera to the caller. The swap itself is the caller's
 * (AtlasCanvas is controlled): it renders the new view and camera, and
 * CanvasCamera applies that camera without animation, so the same ground
 * stays under the centre.
 *
 * A move the canvas makes itself (a fit, an explicit camera) never hands off:
 * only a zoom that follows a user input event on the map does. Input arms a
 * flag; a pan's moveend, a new view, a new fit request and every explicit
 * camera the canvas applies (`disarm`, from CanvasCamera) clear it. So a click
 * or a Tab that moves nothing can't make the caller's next move a handoff.
 * Callers move the map through `camera`; a layer that calls `map.setView`
 * itself bypasses the disarm.
 *
 * A pan's moveend that comes just after input (within
 * `INPUT_STOP_WINDOW_MS`) keeps the flag: wheel, pinch and double-click stop a
 * running fling, and Leaflet fires that fling's moveend before the zoom's
 * zoomstart, so it would disarm the zoom (R-40). A moveend while a zoom is in
 * flight with no zoom animation running ends that zoom: in calm mode a pinch
 * never fires zoomend (P-04 review).
 *
 * The zoom's direction (zoom at zoomstart against zoomend) and the canvas's
 * floor go to `nextView`: a zoom in only enters, a zoom out only leaves.
 *
 * The anchor (P-04): a wheel, double-click or pinch zooms about the pointer,
 * not the centre, so zooming at a child frame's edge slides the frame off the
 * centre and the zoom dead-ended at max zoom with the frame under the cursor.
 * `nextView` is asked about the zoom's anchor (`zoomAnchor`: the ground that
 * stayed put on screen), and the handoff keeps that ground under the same
 * screen point. A pinch's anchor is the ground under the fingers as they lift
 * (`pinchedGround`): fingers that move along leave nothing put. A zoom about
 * the centre (keyboard, buttons) has the centre as its anchor. Otherwise the
 * centre has a say only when there is no anchor, or once a zoom in can go no
 * closer (`viewAtDepth`): with one near a map's edge the two lie on different
 * maps, and each would take the zoom back from the other at every step (R-123).
 *
 * A zoom hands off as many levels as it crossed (R-123): nothing on screen
 * moves, and the view is the map one is really in. A
 * glide (a breadcrumb or Reset, `CanvasGlide`) marks its own zoomstart, and
 * the glide ends without a handoff when it lands (zoomend) or a drag stops it
 * (moveend only). A wheel or pinch that stops it starts a zoom of its own
 * (a new zoomstart), which hands off as usual; so does a wheel batch that
 * lands just after the glide, since input in `INPUT_STOP_WINDOW_MS` keeps
 * the flag.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import type { MapTree } from "../ocean/mapTree";
import { nextView, type TreeView, type ViewCamera } from "../ocean/zoomHandoff";
import type { Point } from "../content/schema";
import { fromLatLng } from "./canvasGeometry";
import { INPUT_STOP_WINDOW_MS, anchoredHandoff, zoomAnchor } from "./zoomAnchor";
import { pinchedGround } from "./quickPinch";
import { SAME_ZOOM, viewAtDepth } from "./viewAfterPan";
import type { GlideControl } from "./canvasMotion";
import type { WheelGlideHooks } from "./wheelGlide";

/** DOM events that start a user zoom (or a pan, which clears on its moveend). */
const USER_INPUT = ["wheel", "touchstart", "dblclick", "keydown", "mousedown", "pointerdown"];

export type Crossed = NonNullable<WheelGlideHooks["crossed"]>;

export function ZoomHandoff({
  tree,
  view,
  viewKey,
  viewHeight,
  fitKey,
  armed,
  glide,
  turnOf,
  crossed,
  onViewChange,
}: {
  tree: MapTree;
  view: TreeView;
  /** Changes whenever the view (and so the coordinate space) changes. */
  viewKey: string;
  viewHeight: number;
  /** Changes on every fit request: a fit is the canvas's move, not the user's. */
  fitKey: string;
  /** The user-input flag, shared with AtlasCanvas so CanvasCamera can clear it. */
  armed: MutableRefObject<boolean>;
  /** P-06: marks the zoomstart of the canvas's own glide (CanvasGlide). */
  glide?: MutableRefObject<GlideControl>;
  /** How far a view lies turned on screen, in degrees (R-123). */
  turnOf?: (view: TreeView) => number;
  /** Filled in here: whether a zoom that ended now, about this spot, would hand off. */
  crossed?: MutableRefObject<Crossed | null>;
  onViewChange?: (view: TreeView, camera: ViewCamera) => void;
}) {
  const map = useMap();
  const latest = useRef({ tree, view, turnOf, onViewChange });
  useEffect(() => {
    latest.current = { tree, view, turnOf, onViewChange };
  });

  // A new fit request is the canvas's own move.
  useEffect(() => {
    armed.current = false;
  }, [armed, fitKey]);

  useEffect(() => {
    if (!crossed) return;
    crossed.current = (at, direction) => {
      const { tree: t, view: v, onViewChange: report } = latest.current;
      if (!report) return false;
      const { x: width, y: height } = map.getSize();
      const opts = { direction, minZoom: map.getMinZoom() };
      const center = fromLatLng(viewHeight, map.containerPointToLatLng(at));
      const camera = { center, zoom: map.getZoom() };
      return nextView(t, v, camera, { width, height }, opts).kind === "handoff";
    };
    return () => {
      crossed.current = null;
    };
  }, [map, viewHeight, crossed]);

  useEffect(() => {
    armed.current = false;
    // The zoom in flight: its zoom and centre at zoomstart; null between zooms.
    // "glide": the canvas's own glide (P-06), which never hands off.
    let zoomFrom: { zoom: number; center: Point } | "glide" | null = null;
    // Where the last move left the centre. After a drag, a zoom without animation (calm mode) first
    // puts the map's pane back, so at its zoomstart Leaflet gives the centre from before the drag.
    let rested: Point | null = null;
    const onMove = () => {
      rested = fromLatLng(viewHeight, map.getCenter());
    };
    // When the last user input came (performance.now()).
    let inputAt = -Infinity;
    const el = map.getContainer();
    const mark = () => {
      armed.current = true;
      inputAt = performance.now();
    };
    for (const e of USER_INPUT) el.addEventListener(e, mark, { capture: true, passive: true });
    // The first zoomstart of a zoom counts: a calm-mode pinch past a zoom limit
    // fires a second one at touchend (`_resetView` clamps the zoom back), which
    // would read the zoom's direction from that last step.
    const onZoomStart = () => {
      if (glide?.current.flying) {
        glide.current.flying = false;
        zoomFrom = "glide";
        return;
      }
      // A zoomstart during a glide is a new zoom: Leaflet stopped the flight
      // (`_stop`, no zoomend) for it. A user's wheel or pinch hands off as usual.
      if (zoomFrom !== null && zoomFrom !== "glide") return;
      const center = rested ?? fromLatLng(viewHeight, map.getCenter());
      zoomFrom = { zoom: map.getZoom(), center };
    };
    // The zoom has settled: hand off if the user made it.
    const finish = () => {
      const from = zoomFrom;
      zoomFrom = null;
      if (from === "glide") {
        // The glide landed (or a drag stopped it): the canvas's move, no
        // handoff. Input in its last moments (a wheel batch still waiting on
        // Leaflet's 40 ms debounce) keeps the flag for its own zoom.
        if (performance.now() - inputAt > INPUT_STOP_WINDOW_MS) armed.current = false;
        return;
      }
      if (!armed.current) return;
      armed.current = false;
      const zoom = map.getZoom();
      const direction =
        from === null || from.zoom === zoom ? undefined : zoom > from.zoom ? "in" : "out";
      if (from !== null && direction === undefined) return;
      handOff(from, zoom, direction);
    };
    const pinched = (): { point: Point; offset: Point } | null => {
      const ground = pinchedGround(map);
      if (!ground) return null;
      // Not `latLngToContainerPoint`, which rounds: the picture would jump by that.
      const { x, y } = map.project(ground).subtract(map.project(map.getCenter()));
      return { point: fromLatLng(viewHeight, ground), offset: [x, y] };
    };
    /** Hands off if the zoom crossed a threshold. */
    const handOff = (
      from: { zoom: number; center: Point } | null,
      zoom: number,
      direction: "in" | "out" | undefined,
    ) => {
      const { tree: t, view: v, turnOf: turns, onViewChange: report } = latest.current;
      if (!report) return;
      const size = map.getSize();
      const center = fromLatLng(viewHeight, map.getCenter());
      const camera = { center, zoom, turn: turns?.(v) ?? 0 };
      const opts = { direction, minZoom: map.getMinZoom() };
      // The ground under the fingers or the pointer, or the centre when nothing stayed put.
      const anchor = pinched() ??
        (from && zoomAnchor(from.center, from.zoom, center, zoom, size, turns?.(v))) ?? {
          point: center,
          offset: [0, 0] as Point,
        };
      const r =
        anchoredHandoff(t, v, anchor, zoom, size, opts, turns) ??
        (direction === "in" && zoom >= map.getMaxZoom() - SAME_ZOOM
          ? viewAtDepth(t, v, camera, size)
          : null);
      if (r) report(r.view, r.camera);
    };
    const onZoomEnd = finish;
    // Leaflet fires zoomend before moveend; a pan has only moveend, which
    // clears the flag, with two exceptions:
    // - A zoom in flight whose zoomend never comes: in calm mode
    //   (zoomAnimation off) a pinch's touchend `_resetView`s at the zoom the
    //   pinch already shows, so it fires only moveend. That moveend ends the
    //   zoom. During a running zoom animation a moveend is ignored.
    // - The moveend of a pan stopped by the input that starts a zoom (R-40):
    //   wheel, pinch and double-click call `map._stop()`, which ends a running
    //   fling with a moveend before the zoom's zoomstart. A moveend this soon
    //   after input keeps the flag; an explicit camera still clears it.
    const onMoveEnd = () => {
      if (zoomFrom !== null) {
        if (!(map as unknown as { _animatingZoom?: boolean })._animatingZoom) finish();
        return;
      }
      if (performance.now() - inputAt <= INPUT_STOP_WINDOW_MS) return;
      armed.current = false;
    };
    map.on("move", onMove);
    map.on("zoomstart", onZoomStart);
    map.on("zoomend", onZoomEnd);
    map.on("moveend", onMoveEnd);
    return () => {
      for (const e of USER_INPUT) el.removeEventListener(e, mark, { capture: true });
      map.off("move", onMove);
      map.off("zoomstart", onZoomStart);
      map.off("zoomend", onZoomEnd);
      map.off("moveend", onMoveEnd);
    };
  }, [map, viewKey, viewHeight, armed, glide]);

  return null;
}
