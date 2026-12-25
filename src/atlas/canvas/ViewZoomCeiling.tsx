import { useEffect, useRef, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import type { Point } from "../content/schema";
import { whenMapHasSize } from "../map/whenMapHasSize";
import type { MapTree } from "../ocean/mapTree";
import { nextView, type TreeView } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { CANVAS_MAX_ZOOM } from "./OceanZoomLimit";
import { viewZoomLimits } from "./zoomAnchor";

/** How far past the limit a zoom may go when it is about to enter a map. */
const ENTER_ROOM = 1;

/**
 * How close the view can be zoomed: the map's own "Closest in" (`zoom.max`),
 * raised where needed so it still fits the screen and every map inside it can
 * be entered (`viewZoomLimits`). Recomputed when the canvas resizes.
 *
 * At the limit with a map inside under the screen's centre, the pointer
 * (wheel) or the fingers (pinch), one more zoom in is allowed: it enters that
 * map (`ZoomHandoff`). Without this, a player who zoomed all the way in first
 * and then moved over to the map could not zoom into it: a zoom that can't
 * change anything never starts, and "Zoom in" is off.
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
  const mapId = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    const shown: TreeView = mapId === null ? { kind: "ocean" } : { kind: "map", mapId };
    let limit = CANVAS_MAX_ZOOM;
    const set = (max: number) => {
      if (map.options.maxZoom === max) return;
      map.options.maxZoom = max;
      map.fire("zoomlevelschange");
    };
    const apply = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      limit = viewZoomLimits(tree, shown, size, CANVAS_MAX_ZOOM)[1];
      set(limit);
      if (map.getZoom() > limit) {
        armed.current = false;
        map.setZoom(limit, { animate: false });
      }
    };
    /** Whether a zoom in at `center` would enter a map. */
    const enters = (center: Point) => {
      const { x: width, y: height } = map.getSize();
      const opts = { direction: "in", maxZoom: CANVAS_MAX_ZOOM } as const;
      return (
        nextView(tree, shown, { center, zoom: limit }, { width, height }, opts).kind !== "stay"
      );
    };
    const aim = (at?: Point) => {
      const room = enters(fromLatLng(viewHeight, map.getCenter())) || (!!at && enters(at));
      // A zoom that used the room but entered nothing stays where it is.
      const max = Math.max(limit, map.getZoom());
      set(room ? max + ENTER_ROOM : max);
    };
    const aimAt = (clientX: number, clientY: number) => {
      const r = box.getBoundingClientRect();
      const p = map.containerPointToLatLng([clientX - r.left, clientY - r.top]);
      aim(fromLatLng(viewHeight, p));
    };
    const onMoveEnd = () => aim();
    const onResize = () => {
      apply();
      aim();
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) aimAt(e.clientX, e.clientY);
    };
    const onTouch = (e: TouchEvent) => {
      if (e.touches?.length !== 2) return;
      const [a, b] = [e.touches[0], e.touches[1]];
      aimAt((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
    };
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
    });
    return () => {
      cancel();
      map.off("resize", onResize);
      map.off("moveend", onMoveEnd);
      box.removeEventListener("wheel", onWheel, { capture: true });
      box.removeEventListener("touchstart", onTouch, { capture: true });
    };
  }, [map, tree, mapId, viewKey, viewHeight, armed]);
  return null;
}
