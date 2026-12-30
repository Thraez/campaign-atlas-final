/**
 * Marks the canvas while its map moves (R-123): `data-moving` on it stops, by CSS, what costs
 * frames and is not missed meanwhile. The waves of the sea stand still (they go on where
 * they stopped, so nothing jumps), and a mark that changes with the zoom in every frame does
 * not also ease from one to the next.
 *
 * It stays on a little after a move, so a wheel's notches and a handoff are one movement.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect } from "react";
import { useMap } from "react-leaflet";

export const MOVING_ATTRIBUTE = "data-moving";
const AFTER_MS = 200;

export function QuietWhileMoving() {
  const map = useMap();
  useEffect(() => {
    const canvas = map.getContainer?.().closest("[data-canvas-view]");
    if (!canvas) return;
    let timer = 0;
    const start = () => {
      window.clearTimeout(timer);
      if (!canvas.hasAttribute(MOVING_ATTRIBUTE)) canvas.setAttribute(MOVING_ATTRIBUTE, "");
    };
    const end = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => canvas.removeAttribute(MOVING_ATTRIBUTE), AFTER_MS);
    };
    map.on("movestart", start);
    map.on("moveend", end);
    return () => {
      window.clearTimeout(timer);
      canvas.removeAttribute(MOVING_ATTRIBUTE);
      map.off("movestart", start);
      map.off("moveend", end);
    };
  }, [map]);
  return null;
}
