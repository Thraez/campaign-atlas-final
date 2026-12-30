import { useEffect, useRef, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import type { Point } from "../content/schema";
import { whenMapHasSize } from "../map/whenMapHasSize";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { CANVAS_MAX_ZOOM } from "./OceanZoomLimit";
import { seaCeiling } from "./panBack";
import { closestAt, setCeiling, viewZoomLimits, zoomCeiling } from "./zoomAnchor";

/** So long after a turn of the wheel the pointer is still where the zoom goes. */
const HAND_MS = 400;

/**
 * How close the view can be zoomed: the map's own "Closest in" (`zoom.max`),
 * raised where needed so it still fits the screen and every map inside it can
 * be entered (`zoomCeiling`). Recomputed when the canvas resizes.
 *
 * With a map inside under the screen's centre, the pointer (wheel) or the
 * fingers (pinch), the limit is that map's own, or that of the deepest one there
 * (`closestAt`, R-123): one zoom in goes on through every map on the way. A zoom out of a small
 * map stays as close as it is (R-125), and gets no closer beside it.
 *
 * Over open sea a zoom in stops while a map still shows (`seaCeiling`, R-125), so that no one ends
 * on a blank screen. The page's own moves are held to the view's limit only (`openCeiling`).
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
  turn,
  roam,
  armed,
}: {
  tree: MapTree;
  view: TreeView;
  viewKey: string;
  viewHeight: number;
  /** How far the view lies turned on screen, in degrees. */
  turn: number;
  /** Open sea is no limit: in the editor a new map may go anywhere. */
  roam: boolean;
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
    let limit = CANVAS_MAX_ZOOM;
    const set = (max: number) => setCeiling(map, max);
    const apply = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      limit = zoomCeiling(tree, shown, size);
      // A camera on its way here may come from a small map inside: `aim` takes this back after it.
      const most = viewZoomLimits(tree, shown, size)[1];
      set(most);
      if (map.getZoom() > most) {
        armed.current = false;
        map.setZoom(most, { animate: false });
      }
    };
    const aim = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      const center = fromLatLng(viewHeight, map.getCenter());
      const spots = [center];
      let at: Point = [size.x / 2, size.y / 2];
      if (hand.current && performance.now() < hand.current.until) {
        const r = box.getBoundingClientRect();
        at = [hand.current.x - r.left, hand.current.y - r.top];
        spots.push(fromLatLng(viewHeight, map.containerPointToLatLng(at)));
      }
      const zoom = map.getZoom();
      const most = Math.max(limit, ...spots.map((p) => closestAt(tree, shown, p, size)));
      const camera = { center, zoom, turn };
      const vp = { width: size.x, height: size.y };
      const sea = roam ? most : seaCeiling(tree, shown, camera, vp, at, most);
      // A zoom that went past the limit beside the map inside stays where it is.
      set(Math.max(sea, zoom));
    };
    const aimAt = (x: number, y: number, forMs: number) => {
      hand.current = { x, y, until: performance.now() + forMs };
      aim();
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
    const onTouchEnd = () => {
      hand.current = null;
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
      box.addEventListener("wheel", onWheel, { capture: true, passive: true });
      box.addEventListener("touchstart", onTouch, { capture: true, passive: true });
      box.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
      box.addEventListener("dblclick", onDoubleClick, { capture: true });
    });
    return () => {
      cancel();
      map.off("resize", onResize);
      map.off("moveend", onMoveEnd);
      box.removeEventListener("wheel", onWheel, { capture: true });
      box.removeEventListener("touchstart", onTouch, { capture: true });
      box.removeEventListener("touchend", onTouchEnd, { capture: true });
      box.removeEventListener("dblclick", onDoubleClick, { capture: true });
    };
  }, [map, tree, mapId, viewKey, viewHeight, turn, roam, armed]);
  return null;
}
