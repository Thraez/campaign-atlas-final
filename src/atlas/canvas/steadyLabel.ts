/**
 * A map's name that keeps its place cheaply while the map zooms (R-123). Leaflet asks the
 * browser for a label's size every time it places it, after it has just moved other things:
 * the whole page is laid out again for every name, in every frame. A name's size changes only
 * with its text or its font, so it is measured once for each.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import L from "leaflet";

type Label = L.Tooltip & {
  _container?: HTMLElement;
  _setPosition(at: L.Point): void;
  /** Leaflet calls this when the content is new; a tooltip does nothing here. */
  _updateLayout(): void;
};

/** Keeps a permanent label with `direction: "center"` in the middle of its spot. */
export function steadyLabel(tooltip: L.Tooltip): void {
  const label = tooltip as Label;
  let half: L.Point | null = null;
  label._updateLayout = () => {
    half = null;
  };
  label._setPosition = (at) => {
    const el = label._container;
    if (!el) return;
    if (!half) {
      const size = new L.Point(el.offsetWidth, el.offsetHeight);
      if (size.x > 0) half = size.divideBy(2);
    }
    L.DomUtil.setPosition(el, half ? at.subtract(half).round() : at);
  };
}
