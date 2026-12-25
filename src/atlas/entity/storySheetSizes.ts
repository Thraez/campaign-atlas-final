/**
 * The three heights of the phone's story sheet, as numbers: for a drag, and for
 * keeping a pin in the part of the map the sheet leaves free. The same heights
 * are in `.atlas-story-sheet` (src/index.css).
 */
export type SheetSize = "peek" | "half" | "full";

const ORDER: readonly SheetSize[] = ["peek", "half", "full"];
/** A drag this long always goes on to the next height. */
const STEP_PX = 40;

/** The strip and the gap above a full sheet grow with the reader's text size. */
function rem(n: number): number {
  const root = typeof document === "undefined" ? null : document.documentElement;
  return n * ((root && parseFloat(getComputedStyle(root).fontSize)) || 16);
}

/** What the clock and the camera take at the top (index.css); 0 on most screens. */
function screenTop(): number {
  if (typeof document === "undefined") return 0;
  const top = getComputedStyle(document.documentElement).getPropertyValue("--atlas-screen-top");
  return parseFloat(top) || 0;
}

export function sheetHeightPx(size: SheetSize, screenHeight: number): number {
  const full = screenHeight - rem(2.5) - screenTop();
  if (size === "peek") return rem(8.25);
  if (size === "half") return Math.max(screenHeight * 0.52, Math.min(rem(18), full));
  return full;
}

/** What a press on the handle does: the strip opens, half and full change places. */
export const nextSize = (size: SheetSize): SheetSize => (size === "half" ? "full" : "half");

/** The height a drag of `up` pixels (negative: down) ends at; null when it is dragged away. */
export function sizeAfterDrag(size: SheetSize, up: number, screenHeight: number): SheetSize | null {
  const at = sheetHeightPx(size, screenHeight) + up;
  const nearest = ORDER.reduce((a, b) =>
    Math.abs(sheetHeightPx(b, screenHeight) - at) < Math.abs(sheetHeightPx(a, screenHeight) - at)
      ? b
      : a,
  );
  if (nearest !== size || Math.abs(up) < STEP_PX) return nearest;
  const i = ORDER.indexOf(size) + (up > 0 ? 1 : -1);
  return i < 0 ? null : (ORDER[i] ?? size);
}

/**
 * How far to move a camera down the map, in map pixels, so that the spot at its
 * centre shows in the middle of what the sheet leaves free.
 */
export const liftBy = (size: SheetSize, screenHeight: number, zoom: number): number =>
  sheetHeightPx(size === "full" ? "half" : size, screenHeight) / 2 / 2 ** zoom;
