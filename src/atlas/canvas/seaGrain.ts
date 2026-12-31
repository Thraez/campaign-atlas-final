/**
 * The ripples of the sea (R-122, engine 2) at every zoom. They are one small picture that
 * repeats, laid over the sea in several sizes, each twice the last. Two sizes show at a time:
 * the finer one comes in as the coarser one grows, so on screen the ripples keep about one size
 * and are never blown up into pixels. Every size lies fixed on the sea and moves and grows with
 * it: while the map moves nothing changes but how visible each one is.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { SeaTint } from "../content/schema";
import { HUGE_PX } from "../ocean/zoomHandoff";

/** A size is alone on screen where it repeats after this many px. */
const REPEAT_PX = 512;
/** The smallest a whole sea is shown, in px. */
const SMALLEST_SEA_PX = 256;

/** The sizes a sea needs from its smallest on screen to its largest, in its canvas's pixels. */
export function grainSizes({ grain, width, height }: SeaTint): number[] {
  if (!grain?.src || !(grain.size > 0)) return [];
  const side = Math.max(width, height);
  // In whole steps from the size that is given.
  const step = (seaPx: number) => Math.log2((REPEAT_PX * side) / seaPx / grain.size);
  const [finest, coarsest] = [Math.floor(step(HUGE_PX)), Math.ceil(step(SMALLEST_SEA_PX))];
  return Array.from({ length: coarsest - finest + 1 }, (_, i) => grain.size * 2 ** (coarsest - i));
}

/** How visible a size is; `zoom` is log2 of screen px per px of the canvas. Two at a time, together as strong as one. */
export function grainShare(size: number, zoom: number): number {
  const off = Math.abs(Math.log2(size / REPEAT_PX) + zoom);
  return off < 1 ? Math.cos((off * Math.PI) / 2) : 0;
}

export const GRAIN_CLASS = "atlas-sea-grain";

/** Shows the sizes for this zoom. `transition`: how they go over with a running zoom. */
export function showGrain(scene: HTMLElement, zoom: number, transition: string): void {
  for (const { dataset, style } of scene.querySelectorAll<HTMLElement>(`.${GRAIN_CLASS}`)) {
    const opacity = String(+grainShare(Number(dataset.size), zoom).toFixed(3));
    // One that is out costs the browser nothing. While a zoom runs one that showed may still be on its
    // way out; the others stay hidden, as each is a layer as large as the screen.
    const leaving = transition !== "" && style.visibility === "visible";
    const visibility = opacity !== "0" || leaving ? "visible" : "hidden";
    if (style.transition !== transition) style.transition = transition;
    if (style.opacity !== opacity) style.opacity = opacity;
    if (style.visibility !== visibility) style.visibility = visibility;
  }
}
