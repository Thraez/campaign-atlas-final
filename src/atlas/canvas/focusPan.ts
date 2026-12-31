/**
 * Brings what has just got the keyboard's focus on screen, no further than needed.
 *
 * - A pan still on its way (for the stop before) ends first: it would carry this one off.
 * - Any other move goes on: a glide that is stopped halfway tells no one it has ended. The pan
 *   comes when it has landed, if the focus is still there.
 * - The window that comes back gives its element the focus again. That is no reason to move.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useCallback, useEffect, useRef } from "react";
import type L from "leaflet";
import { useMap } from "react-leaflet";

/** `at` is asked when the pan starts. */
export type PanToFocus = (el: Element, at: () => L.LatLng, options: L.PanInsideOptions) => void;

export function usePanToFocus(): PanToFocus {
  const map = useMap();
  const moving = useRef(false);
  /** The pan that comes when the map has landed. */
  const next = useRef<(() => void) | null>(null);
  /** What had the focus when the window lost it. */
  const left = useRef<Element | null>(null);

  useEffect(() => {
    let landed = 0;
    const start = () => {
      moving.current = true;
    };
    const end = () => {
      moving.current = false;
      if (!next.current) return;
      window.clearTimeout(landed);
      // After all that hears of the end: it can go over to another view.
      landed = window.setTimeout(() => {
        if (!moving.current) next.current?.();
      });
    };
    map.on("movestart", start);
    map.on("moveend", end);
    return () => {
      window.clearTimeout(landed);
      map.off("movestart", start);
      map.off("moveend", end);
    };
  }, [map]);

  useEffect(() => {
    let back = 0;
    const leave = () => {
      window.clearTimeout(back);
      left.current = document.activeElement;
    };
    const come = () => {
      // The element's own event comes just before or after the window's.
      back = window.setTimeout(() => {
        left.current = null;
      });
    };
    window.addEventListener("blur", leave);
    window.addEventListener("focus", come);
    return () => {
      window.clearTimeout(back);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", come);
    };
  }, []);

  return useCallback(
    (el, at, options) => {
      if (left.current === el) return;
      const pan = () => {
        next.current = null;
        if (document.activeElement === el) map.panInside(at(), options);
      };
      const run = (map as L.Map & { _panAnim?: { _inProgress?: boolean; stop(): void } })._panAnim;
      if (run?._inProgress) run.stop();
      if (moving.current) next.current = pan;
      else pan();
    },
    [map],
  );
}
