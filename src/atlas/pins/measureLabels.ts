/**
 * How big pin names are on screen (R-91). All are laid out unseen in one go and
 * read together. Leaflet measures each name whenever it puts it down, so the
 * browser had to lay out the page again for every single one, at every zoom: with
 * 200 pins that held up a phone for seconds.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import L from "leaflet";
import type { LabelSize } from "./labelLayout";

export interface LabelText {
  text: string;
  /** The second line of a pin that opens another map. */
  opens?: string;
}

/** Near enough while nothing is laid out (a page not on screen, a test). */
export function guessSize({ text, opens }: LabelText): LabelSize {
  const longest = Math.max(text.length, opens?.length ?? 0);
  return { width: longest * 7 + 18, height: opens ? 35 : 21 };
}

/** The size of each, in order; null when nothing could be laid out. `labelClass` and `opensClass` are what the real ones wear, and `parent` is where they get their style. */
export function measureLabels(
  labels: readonly LabelText[],
  labelClass: string,
  opensClass: string,
  parent: HTMLElement = document.body,
): LabelSize[] | null {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "fixed", top: "0", left: "0", visibility: "hidden" });
  const els = labels.map(({ text, opens }) => {
    const el = document.createElement("div");
    el.className = `leaflet-tooltip ${labelClass}`;
    el.textContent = text;
    if (opens !== undefined) {
      const line = document.createElement("span");
      line.className = opensClass;
      line.textContent = opens;
      el.appendChild(line);
    }
    box.appendChild(el);
    return el;
  });
  parent.appendChild(box);
  const sizes = els.map((el) => ({ width: el.offsetWidth, height: el.offsetHeight }));
  box.remove();
  return sizes.some((s) => s.width === 0) ? null : sizes;
}

/** What Leaflet's own `_setPosition` works with (1.9). */
interface PlacedTooltip {
  _container: HTMLElement;
  _getAnchor(): L.Point;
  _setPosition(pos: L.Point): void;
}

/** Let a name above its pin (`direction: "top"`) be put down by the size it is known to have. */
export function placeBySize(tooltip: L.Tooltip, size: LabelSize): void {
  const t = tooltip as unknown as PlacedTooltip;
  const half = L.point(size.width / 2, size.height).round();
  const offset = L.point(tooltip.options.offset ?? [0, 0]);
  t._setPosition = (pos) => {
    t._container.classList.add("leaflet-tooltip-top");
    L.DomUtil.setPosition(t._container, pos.subtract(half).add(offset).add(t._getAnchor()));
  };
}
