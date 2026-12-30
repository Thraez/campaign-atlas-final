/**
 * No one gets lost at sea (R-123): after a drag, with its run-on, or a pan with the arrow keys
 * that leaves no map within reach, the canvas slides back until the nearest one shows
 * (`panBack.ts`). With reduced motion it jumps.
 *
 * It waits until the hand is off: `SETTLE_IDLE_MS` after the last move, and never while an arrow
 * key is held. A zoom calls it off, and so does any other touch of the map; a glide or another
 * move of the canvas's own never starts it, nor does its own slide. It clears the user-input flag
 * (`armed`), so it never hands off.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, type MutableRefObject } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { GLIDE_SECONDS } from "./canvasMotion";
import { SETTLE_IDLE_MS } from "./OceanZoomLimit";
import { mapsToReach, panBack } from "./panBack";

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
}: {
  tree: MapTree;
  view: TreeView;
  viewHeight: number;
  /** How far the view lies turned on screen, in degrees. */
  turn: number;
  reduceMotion: boolean;
  /** ZoomHandoff's user-input flag, cleared before this moves the map. */
  armed: MutableRefObject<boolean>;
}) {
  const map = useMap();
  const at = view.kind === "map" ? view.mapId : null;
  useEffect(() => {
    if (!(map instanceof L.Map)) return;
    const box = map.getContainer();
    /** The user has panned, and it has not been looked at yet. */
    let panned = false;
    let keyHeld = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => clearTimeout(timer);
    const forget = () => {
      wait();
      panned = false;
    };
    const slide = () => {
      const { _animatingZoom, _panAnim, dragging } = map as unknown as Moving;
      // Its own end comes, and asks again.
      if (_animatingZoom || _panAnim?._inProgress || dragging?.moving?.()) return;
      panned = false;
      const { x: width, y: height } = map.getSize();
      if (!(width > 0 && height > 0)) return;
      const camera = { center: fromLatLng(viewHeight, map.getCenter()), zoom: map.getZoom(), turn };
      const here: TreeView = at === null ? { kind: "ocean" } : { kind: "map", mapId: at };
      const by = panBack(mapsToReach(tree, here, camera, { width, height }), { width, height });
      if (!by) return;
      armed.current = false;
      map.panBy(by, { animate: !reduceMotion, duration: GLIDE_SECONDS });
    };
    const look = () => {
      wait();
      if (panned && !keyHeld) timer = setTimeout(slide, SETTLE_IDLE_MS);
    };
    const onDragEnd = () => {
      panned = true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      // Leaflet pans only while the map itself has the focus.
      if (!isPanKey(e) || e.target !== box) return;
      wait();
      panned = keyHeld = true;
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
