import { useEffect, type MutableRefObject } from "react";
import { useMap } from "react-leaflet";
import { whenMapHasSize } from "../map/whenMapHasSize";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { CANVAS_MAX_ZOOM } from "./OceanZoomLimit";
import { viewZoomLimits } from "./zoomAnchor";

/**
 * How close the view can be zoomed: the map's own "Closest in" (`zoom.max`),
 * raised where needed so it still fits the screen and every map inside it can
 * be entered (`viewZoomLimits`). Recomputed when the canvas resizes.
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
  armed,
}: {
  tree: MapTree;
  view: TreeView;
  viewKey: string;
  /** ZoomHandoff's user-input flag, cleared before this moves the map. */
  armed: MutableRefObject<boolean>;
}) {
  const map = useMap();
  const mapId = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    const shown: TreeView = mapId === null ? { kind: "ocean" } : { kind: "map", mapId };
    const apply = () => {
      const size = map.getSize();
      if (!(size.x > 0 && size.y > 0)) return;
      const max = viewZoomLimits(tree, shown, size, CANVAS_MAX_ZOOM)[1];
      if (map.options.maxZoom === max) return;
      map.options.maxZoom = max;
      map.fire("zoomlevelschange");
      if (map.getZoom() > max) {
        armed.current = false;
        map.setZoom(max, { animate: false });
      }
    };
    const cancel = whenMapHasSize(map, () => {
      apply();
      map.on("resize", apply);
    });
    return () => {
      cancel();
      map.off("resize", apply);
    };
  }, [map, tree, mapId, viewKey, armed]);
  return null;
}
