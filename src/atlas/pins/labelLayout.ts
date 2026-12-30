/**
 * Which pin names stand on the map and which wait for the pointer (R-91).
 *
 * Names give way to each other: the most important is placed first, and one
 * that would lie on a name already there, or on that name's pin, shows only
 * when its pin is pointed at or has the focus. So a name appears as soon as
 * zooming in makes room for it. No Leaflet and no DOM here: only boxes in screen pixels.
 */
import type { PinLabelMode } from "./presets";

export type PinLabelDecision = "always" | "hover" | "none";

export interface LabelSize {
  width: number;
  height: number;
}

export interface LabelCandidate {
  /** The pin's point on screen, in pixels from any fixed corner. */
  x: number;
  y: number;
  size: LabelSize;
  mode: PinLabelMode;
}

/** How far above the pin's point Leaflet puts the lower edge of its name (offset plus the arrow). */
export const LABEL_RISE_PX = 30;
/** The pin's mark: this far to each side of its point, and this far up. */
const MARK_HALF_PX = 11;
const MARK_HEIGHT_PX = 20;
/** Air between two names. */
const GAP_PX = 4;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right + GAP_PX &&
  b.left < a.right + GAP_PX &&
  a.top < b.bottom + GAP_PX &&
  b.top < a.bottom + GAP_PX;

const nameBox = ({ x, y, size }: LabelCandidate): Box => ({
  left: x - size.width / 2,
  right: x + size.width / 2,
  top: y - LABEL_RISE_PX - size.height,
  bottom: y - LABEL_RISE_PX,
});

const markBox = ({ x, y }: LabelCandidate): Box => ({
  left: x - MARK_HALF_PX,
  right: x + MARK_HALF_PX,
  top: y - MARK_HEIGHT_PX,
  bottom: y,
});

const shifted = (b: Box, dx: number): Box => ({ ...b, left: b.left + dx, right: b.right + dx });

/**
 * One decision per pin, in the order given. `candidates` come most important first; those the DM
 * set to "always" go before the others. `wrap` is the map's width on screen
 * when it repeats sideways: a name at one edge then also gives way to the
 * copy beside it.
 */
export function placeLabels(candidates: readonly LabelCandidate[], wrap = 0): PinLabelDecision[] {
  const out = candidates.map((c): PinLabelDecision => (c.mode === "never" ? "none" : "hover"));
  const taken: Box[] = [];
  const copies = wrap > 0 ? [0, -wrap, wrap] : [0];
  const place = (c: LabelCandidate, i: number) => {
    const name = nameBox(c);
    const mark = markBox(c);
    // Its own next copy is in the way too, on a map narrower than the name.
    const blocked =
      (wrap > 0 && name.right - name.left + GAP_PX > wrap) ||
      copies.some((dx) => {
        const at = shifted(name, dx);
        return taken.some((t) => overlaps(at, t));
      });
    if (blocked) return;
    out[i] = "always";
    taken.push(name, mark);
  };
  for (const mode of ["always", "auto"]) {
    candidates.forEach((c, i) => {
      if (c.mode === mode) place(c, i);
    });
  }
  return out;
}

/** The line under the name of a pin that opens a map. The same name is not said twice. */
export const opensLine = (name: string, opens: string): string =>
  `Opens ${opens === name ? "its map" : opens}`;
