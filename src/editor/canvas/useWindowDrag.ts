/** Follow the pointer in the view's pixels from a press until it is let go, wherever that is. */
import { useCallback, useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import type { LeafletMouseEvent } from "leaflet";
import { fromLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";

export function useWindowDrag(viewHeight: number) {
  const map = useMap();
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback(
    (
      start: LeafletMouseEvent,
      onMove: (at: Point, e: MouseEvent) => void,
      onEnd: (moved: boolean) => void,
    ) => {
      if (start.originalEvent.button !== 0) return;
      stop.current?.();
      start.originalEvent.preventDefault();
      // Leaflet has already begun a pan with this press; this ends it.
      map.dragging.disable();
      let moved = false;
      const move = (e: MouseEvent) => {
        moved = true;
        onMove(fromLatLng(viewHeight, map.mouseEventToLatLng(e)), e);
      };
      const end = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        map.dragging.enable();
        stop.current = null;
      };
      const up = () => {
        end();
        onEnd(moved);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
      stop.current = end;
    },
    [map, viewHeight],
  );
}
