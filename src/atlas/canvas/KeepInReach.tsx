/**
 * No one gets lost at sea (R-123): after a drag, with its run-on, or a pan with the arrow keys
 * that leaves the ocean, the canvas slides back to its edge; without an ocean, once no map is within
 * reach, until the nearest one shows (`panBack.ts`). With reduced motion it jumps. Then, slide or not, the view becomes the map one
 * looks at (`viewAfterPan.ts`): nothing on screen moves. With `keepView` it stays the one it was.
 *
 * It waits until the hand is off: `SETTLE_IDLE_MS` after the last move, and never while an arrow
 * key is held. A zoom calls it off, and so does any other touch of the map; a glide or another
 * move of the canvas's own never starts it, nor does its own slide. It clears the user-input flag
 * (`armed`), so its slide is no zoom of the user's.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView, ViewCamera } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { GLIDE_SECONDS } from "./canvasMotion";
import { SETTLE_IDLE_MS } from "./OceanZoomLimit";
import { mapsToReach, panBack, seaBack } from "./panBack";
import { viewAfterPan } from "./viewAfterPan";

/** What of a running move Leaflet's types leave out. */
type Moving = {
  _animatingZoom?: boolean;
  _panAnim?: { _inProgress?: boolean };
  dragging?: { moving?: () => boolean };
};

const isPanKey = (e: KeyboardEvent) =>
  e.key.startsWith("Arrow") && !e.altKey && !e.ctrlKey && !e.metaKey;

export function KeepInReach({
  tree,
  view,
  viewHeight,
  turn,
  reduceMotion,
  armed,
  keepView,
  onViewChange,
}: {
  tree: MapTree;
  view: TreeView;
  viewHeight: number;
  /** How far the view lies turned on screen, in degrees. */
  turn: number;
  reduceMotion: boolean;
  /** ZoomHandoff's user-input flag, cleared before this moves the map. */
  armed: MutableRefObject<boolean>;
  /** A pan leads to no other view. */
  keepView: boolean;
  onViewChange?: (view: TreeView, camera: ViewCamera, byPan: true) => void;
}) {
  const map = useMap();
  const report = useRef(keepView ? undefined : onViewChange);
  useEffect(() => {
    report.current = keepView ? undefined : onViewChange;
  });
  const at = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    if (!(map instanceof L.Map)) return;
    const box = map.getContainer();
    /** The user has panned, and it has not been looked at yet. */
    let panned = false;
    /** It has slid back already. */
    let slid = false;
    let keyHeld = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => clearTimeout(timer);
    const forget = () => {
      wait();
      panned = slid = false;
    };
    const settle = () => {
      const { _animatingZoom, _panAnim, dragging } = map as unknown as Moving;
      // Its own end comes, and asks again.
      if (_animatingZoom || _panAnim?._inProgress || dragging?.moving?.()) return;
      const back = !slid;
      panned = slid = false;
      const { x: width, y: height } = map.getSize();
      if (!(width > 0 && height > 0)) return;
      const camera = { center: fromLatLng(viewHeight, map.getCenter()), zoom: map.getZoom(), turn };
      const here: TreeView = at === null ? { kind: "ocean" } : { kind: "map", mapId: at };
      const size = { width, height };
      const by =
        back &&
        (tree.ocean
          ? seaBack(tree, here, camera, size)
          : panBack(mapsToReach(tree, here, camera, size), size));
      if (by) {
        armed.current = false;
        // Its end asks which map one is in now.
        panned = slid = true;
        map.panBy(by, { animate: !reduceMotion, duration: GLIDE_SECONDS });
        return;
      }
      const to = report.current && viewAfterPan(tree, here, camera, size);
      if (to) report.current?.(to.view, to.camera, true);
    };
    const look = () => {
      wait();
      if (panned && !keyHeld) timer = setTimeout(settle, SETTLE_IDLE_MS);
    };
    const onDragEnd = () => {
      panned = true;
      slid = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      // Leaflet pans only while the map itself has the focus.
      if (!isPanKey(e) || e.target !== box) return;
      wait();
      panned = keyHeld = true;
      slid = false;
    };
    const release = () => {
      keyHeld = false;
      look();
    };
    map.on("dragstart zoomstart", forget);
    map.on("dragend", onDragEnd);
    map.on("moveend", look);
    box.addEventListener("keydown", onKeyDown);
    box.addEventListener("keyup", release);
    box.addEventListener("blur", release);
    box.addEventListener("wheel", forget, { passive: true });
    box.addEventListener("pointerdown", wait);
    window.addEventListener("pointerup", look);
    return () => {
      wait();
      map.off("dragstart zoomstart", forget);
      map.off("dragend", onDragEnd);
      map.off("moveend", look);
      box.removeEventListener("keydown", onKeyDown);
      box.removeEventListener("keyup", release);
      box.removeEventListener("blur", release);
      box.removeEventListener("wheel", forget);
      box.removeEventListener("pointerdown", wait);
      window.removeEventListener("pointerup", look);
    };
  }, [map, tree, at, viewHeight, turn, reduceMotion, armed]);
  return null;
}
