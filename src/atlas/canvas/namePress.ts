/** PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only. */
import { useEffect, type RefObject } from "react";
import type L from "leaflet";

/** On the map while the pointer is on such a name: its cursor (`src/index.css`). */
const ON_NAME = "is-on-name";

/**
 * A name that stands beside its map (`nameSide`) takes the pointer as that map's picture does: what
 * happens on the name is told to the map's outline. The name itself lets the pointer through, so that
 * a pin, an area, a route or an editor's handle under it keeps its own presses, and a drag or the
 * wheel is the map's. Only a name one can see: not one that has faded or gives way.
 */
export function useNamePress(
  map: L.Map,
  names: RefObject<ReadonlyMap<string, HTMLElement>>,
  marks: RefObject<ReadonlyMap<string, L.Polygon>>,
) {
  useEffect(() => {
    const box = map.getContainer();
    /** The outline of the map whose name is there. */
    const outlineAt = (e: MouseEvent): Element | undefined => {
      const on = e.target as Element;
      const free = on === box || map.getPane("mapPane")!.contains(on);
      if (!free || on.closest(".leaflet-interactive, .leaflet-popup")) return;
      for (const [id, el] of names.current!) {
        if (!el.dataset.side || !(Number(el.style.getPropertyValue("--name")) >= 0.5)) continue;
        const r = el.firstElementChild!.getBoundingClientRect();
        // The sign beside it is about as wide as the name is high (`boxOf` in pins.ts).
        const right = r.right + (Number(el.style.getPropertyValue("--sign")) > 0 ? r.height : 0);
        const { clientX: x, clientY: y } = e;
        if (x < r.left || x > right || y < r.top || y > r.bottom) continue;
        return marks.current!.get(id)?.getElement();
      }
    };

    let over: Element | undefined;
    let last: MouseEvent | undefined;
    let telling = false;
    // In the capture phase: the old one is left before Leaflet hears of what the pointer is on now.
    const hover = (e: MouseEvent) => {
      if (telling || e.buttons) return; // its own event, or a drag
      last = e;
      const now = e.type === "mouseleave" ? undefined : outlineAt(e);
      if (now === over) return;
      const was = over;
      over = now;
      box.classList.toggle(ON_NAME, !!now);
      // From the name onto the picture it is still on the map.
      if (was?.isConnected && was !== e.target)
        was.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })); // a mouseleave doesn't
      telling = true;
      // Without where it came from: from the picture itself, Leaflet would take it for no change.
      const { clientX, clientY } = e;
      now?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX, clientY }));
      telling = false;
    };
    // The map can move the name away from under a pointer that stands still.
    let frame = 0;
    const moved = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (over && outlineAt(last!) !== over) hover(new MouseEvent("mouseleave"));
      });
    };
    map.on("moveend", moved);
    // Not on to Leaflet: its drag has the real one.
    const down = (e: PointerEvent) => {
      outlineAt(e)?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: false }));
    };
    const click = (e: MouseEvent) => {
      const outline = outlineAt(e);
      if (!outline) return;
      // Leaflet leaves it out itself where it ends a drag.
      e.stopImmediatePropagation();
      outline.dispatchEvent(new MouseEvent("click", e));
    };
    box.addEventListener("mouseover", hover, true);
    box.addEventListener("mousemove", hover, true);
    box.addEventListener("mouseleave", hover);
    box.addEventListener("pointerdown", down, true);
    box.addEventListener("click", click, true);
    return () => {
      box.classList.remove(ON_NAME);
      cancelAnimationFrame(frame);
      map.off("moveend", moved);
      box.removeEventListener("mouseover", hover, true);
      box.removeEventListener("mousemove", hover, true);
      box.removeEventListener("mouseleave", hover);
      box.removeEventListener("pointerdown", down, true);
      box.removeEventListener("click", click, true);
    };
  }, [map, names, marks]);
}
