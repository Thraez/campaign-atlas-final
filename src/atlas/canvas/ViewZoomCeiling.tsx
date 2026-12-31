import { useEffect, useRef, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import { whenMapHasSize } from "../map/whenMapHasSize";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { setCeiling } from "./zoomAnchor";
import { deepestZoom, depthAt } from "./zoomDepth";

/** So long after a turn of the wheel the pointer is still where the zoom goes. */
const HAND_MS = 600;

/**
 * How close one can zoom in, which goes by the spot (`depthAt`, R-125): what lies under the pointer
 * (wheel, double-click), between the fingers (pinch), or else in the middle of the screen (buttons,
 * keys). So one zoom in goes on through every map on the way, and at the end of it the zoom button
 * is off. A zoom that is closer than its spot goes, after a pan or a zoom out of a small map, stays.
 *
 * Sets Leaflet's option directly, as `OceanZoomLimit` does for the floor: its
 * `setMaxZoom` would animate a zoom that is now too close. Place before
 * `CanvasCamera`, so a camera for this view is held to this view's limit.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
export function ViewZoomCeiling({
  tree,
  view,
  viewKey,
  viewHeight,
  armed,
}: {
  tree: MapTree;
  view: TreeView;
  viewKey: string;
  viewHeight: number;
  /** ZoomHandoff's user-input flag, cleared before this moves the map. */
  armed: MutableRefObject<boolean>;
}) {
  const map = useMap();
  const seenKey = useRef<string | null>(null);
  /** Where the hand zooms now, on the page. Kept over a handoff: the wheel runs on. */
  const hand = useRef<{ x: number; y: number; until: number } | null>(null);
  const mapId = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    const shown: TreeView = mapId === null ? { kind: "ocean" } : { kind: "map", mapId };
    let rest: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      // A camera on its way here may come from a deeper spot: `aim` takes this back after it.
      const most = deepestZoom(tree, shown, size);
      setCeiling(map, most);
      if (map.getZoom() > most) {
        armed.current = false;
        map.setZoom(most, { animate: false });
      }
    };
    const aim = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      let spot = map.getCenter();
      if (hand.current && performance.now() < hand.current.until) {
        const r = box.getBoundingClientRect();
        spot = map.containerPointToLatLng([hand.current.x - r.left, hand.current.y - r.top]);
      }
      const depth = depthAt(tree, shown, fromLatLng(viewHeight, spot), size);
      // Closer than that already, after a pan from a deeper spot: it stays where it is.
      setCeiling(map, Math.max(depth, map.getZoom()));
    };
    let zooming = false;
    const onZoomStart = () => {
      zooming = true;
    };
    const onZoomEnd = () => {
      zooming = false;
    };
    /** The zoom button goes by the middle again; not before the hand's own zoom has run out. */
    const letGoIn = (ms: number) => {
      clearTimeout(rest);
      rest = setTimeout(() => {
        if (!zooming || !hand.current) return aim();
        hand.current.until = performance.now() + HAND_MS;
        letGoIn(HAND_MS);
      }, ms);
    };
    const aimAt = (x: number, y: number, forMs: number) => {
      hand.current = { x, y, until: performance.now() + forMs };
      aim();
      if (forMs < Infinity) letGoIn(forMs);
      else clearTimeout(rest);
    };
    const onMoveEnd = () => aim();
    const onResize = () => {
      apply();
      aim();
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) aimAt(e.clientX, e.clientY, HAND_MS);
    };
    const onTouch = (e: TouchEvent) => {
      if (e.touches?.length !== 2) return;
      const [a, b] = [e.touches[0], e.touches[1]];
      aimAt((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, Infinity);
    };
    /**
     * The fingers have lifted. Leaflet still has to draw the pinch's last bit, and holds its zoom to
     * the limit but not its centre: aimed before that, the picture shifts. Its moveend aims; the
     * timer is for two fingers that did not pinch.
     */
    const onTouchEnd = () => {
      if (!hand.current) return;
      hand.current = null;
      clearTimeout(rest);
      rest = setTimeout(aim);
    };
    /** A key or a press takes over: by the middle again. */
    const letGo = () => {
      if (!hand.current) return;
      hand.current = null;
      aim();
    };
    const onDoubleClick = (e: MouseEvent) => aimAt(e.clientX, e.clientY, HAND_MS);
    const box = map.getContainer();
    const cancel = whenMapHasSize(map, () => {
      apply();
      // On a new view the camera is still the old view's: its own moveend aims.
      if (seenKey.current === viewKey) aim();
      seenKey.current = viewKey;
      map.on("resize", onResize);
      map.on("moveend", onMoveEnd);
      map.on("zoomstart", onZoomStart);
      map.on("zoomend", onZoomEnd);
      box.addEventListener("wheel", onWheel, { capture: true, passive: true });
      box.addEventListener("touchstart", onTouch, { capture: true, passive: true });
      box.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
      box.addEventListener("keydown", letGo, { capture: true });
      box.addEventListener("pointerdown", letGo, { capture: true });
      box.addEventListener("dblclick", onDoubleClick, { capture: true });
    });
    return () => {
      cancel();
      clearTimeout(rest);
      map.off("resize", onResize);
      map.off("moveend", onMoveEnd);
      map.off("zoomstart", onZoomStart);
      map.off("zoomend", onZoomEnd);
      box.removeEventListener("wheel", onWheel, { capture: true });
      box.removeEventListener("touchstart", onTouch, { capture: true });
      box.removeEventListener("touchend", onTouchEnd, { capture: true });
      box.removeEventListener("keydown", letGo, { capture: true });
      box.removeEventListener("pointerdown", letGo, { capture: true });
      box.removeEventListener("dblclick", onDoubleClick, { capture: true });
    };
  }, [map, tree, mapId, viewKey, viewHeight, armed]);
  return null;
}
