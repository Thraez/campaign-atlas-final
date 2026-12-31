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
 * The hand gets only a little past the edge, and a drag's run-on ends at it, so that quick drags,
 * which never let the canvas rest, cannot leave it behind.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import type { Point } from "../content/schema";
import type { MapTree } from "../ocean/mapTree";
import type { TreeView, ViewCamera } from "../ocean/zoomHandoff";
import { fromLatLng } from "./canvasGeometry";
import { GLIDE_SECONDS } from "./canvasMotion";
import { SETTLE_IDLE_MS } from "./OceanZoomLimit";
import { KEEP_PX, mapsToReach, panBack, pulled, runOn, wayBack } from "./panBack";
import { viewAfterPan } from "./viewAfterPan";

/** What of a running move Leaflet's types leave out. */
type Moving = {
  _animatingZoom?: boolean;
  _panAnim?: { _inProgress?: boolean };
  dragging?: { moving?: () => boolean; _draggable?: L.Evented & { _newPos: L.Point } };
  _getMapPanePos: () => L.Point;
  /** Leaflet asks it how far a drag may run on; `bounds` are the map's `maxBounds`, here none. */
  _limitOffset: (offset: L.Point, bounds?: L.LatLngBounds) => L.Point;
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
    const inner = map as unknown as Moving;
    /** The way back from the place `by` px on; null where one may be. */
    const back = (by: Point) => {
      const { x: width, y: height } = map.getSize();
      if (!(width > 0 && height > 0)) return null;
      const middle = map.containerPointToLatLng([width / 2 + by[0], height / 2 + by[1]]);
      const camera = { center: fromLatLng(viewHeight, middle), zoom: map.getZoom(), turn };
      const here: TreeView = at === null ? { kind: "ocean" } : { kind: "map", mapId: at };
      return wayBack(tree, here, camera, { width, height });
    };
    /**
     * Without an ocean: the maps on screen as the drag began. Looking for them means a whole scene,
     * too much for each move of the hand.
     */
    let held: { maps: Point[][]; corner: L.Point; zoom: number } | null = null;
    const letGo = () => {
      held = null;
    };
    const backToHeld = (by: Point) => {
      const { x: width, y: height } = map.getSize();
      if (!(width > 0 && height > 0)) return null;
      const zoom = map.getZoom();
      const corner = map.getPixelBounds().min!;
      if (held?.zoom !== zoom) {
        const center = fromLatLng(viewHeight, map.containerPointToLatLng([width / 2, height / 2]));
        const here: TreeView = at === null ? { kind: "ocean" } : { kind: "map", mapId: at };
        const maps = mapsToReach(tree, here, { center, zoom, turn }, { width, height });
        held = { maps, corner, zoom };
      }
      const { maps, corner: began } = held;
      const [dx, dy] = [corner.x - began.x + by[0], corner.y - began.y + by[1]];
      return panBack(
        maps.map((map) => map.map(([x, y]): Point => [x - dx, y - dy])),
        { width, height },
      );
    };
    const onPull = () => {
      const hand = inner.dragging?._draggable;
      if (!hand) return;
      const from = inner._getMapPanePos();
      const by = from.subtract(hand._newPos);
      const { x, y } = map.getSize();
      const slack = tree.ocean ? ([x / 2, y / 2] as const) : ([KEEP_PX, KEEP_PX] as const);
      const [px, py] = pulled([by.x, by.y], tree.ocean ? back : backToHeld, slack);
      if (px !== by.x || py !== by.y) hand._newPos = from.subtract(L.point(px, py)).round();
    };
    const settle = () => {
      const { _animatingZoom, _panAnim, dragging } = inner;
      // Its own end comes, and asks again.
      if (_animatingZoom || _panAnim?._inProgress || dragging?.moving?.()) return;
      const first = !slid;
      panned = slid = false;
      const { x: width, y: height } = map.getSize();
      if (!(width > 0 && height > 0)) return;
      const camera = { center: fromLatLng(viewHeight, map.getCenter()), zoom: map.getZoom(), turn };
      const here: TreeView = at === null ? { kind: "ocean" } : { kind: "map", mapId: at };
      const size = { width, height };
      const by = first && wayBack(tree, here, camera, size);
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
    const hand = inner.dragging?._draggable;
    hand?.on("predrag", onPull);
    inner._limitOffset = (offset, bounds) =>
      bounds
        ? (L.Map.prototype as unknown as Moving)._limitOffset.call(map, offset, bounds)
        : L.point(runOn([offset.x, offset.y], back)).round();
    map.on("dragstart", letGo);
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
      hand?.off("predrag", onPull);
      // Leaflet's own again.
      delete (inner as Partial<Moving>)._limitOffset;
      map.off("dragstart", letGo);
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
