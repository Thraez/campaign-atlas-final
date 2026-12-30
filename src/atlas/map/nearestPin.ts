/** PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only. */
import { useEffect } from "react";
import type L from "leaflet";

const PIN = ".atlas-viewer-pin";

/**
 * A press where the areas of several pins overlap goes to the pin whose middle
 * is nearest: the area for a finger is twice the mark, so on a crowded map the
 * one on top would take presses on its neighbours' marks. A mouse has a smaller
 * area (index.css); there the pin that lights up is the one that opens.
 */
export function useNearestPin(map: L.Map) {
  useEffect(() => {
    const box = map.getContainer();
    const press = (e: MouseEvent) => {
      const hit = (e.target as Element).closest?.(PIN);
      // A press by keyboard or a screen reader is meant for the pin it is on.
      if (!hit || e.detail === 0 || matchMedia("(hover: hover) and (pointer: fine)").matches) {
        return;
      }
      const far = (pin: Element) => {
        const r = pin.getBoundingClientRect();
        return Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY);
      };
      const nearest = document
        .elementsFromPoint(e.clientX, e.clientY)
        .filter((el) => el.matches(PIN))
        .reduce((a, b) => (far(b) < far(a) ? b : a), hit);
      if (nearest === hit) return;
      e.stopImmediatePropagation();
      nearest.dispatchEvent(new MouseEvent("click", e));
    };
    box.addEventListener("click", press, true);
    return () => box.removeEventListener("click", press, true);
  }, [map]);
}
