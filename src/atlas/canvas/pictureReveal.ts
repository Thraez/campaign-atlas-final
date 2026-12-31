/**
 * How a map picture comes in on the shared canvas (P-07).
 *
 * A picture starts hidden (`is-pending`) over its chart paper, a sheet drawn
 * in SVG and CSS (`PaperSheet`). When it has loaded (and, for
 * an `<img>`, decoded) it shows: a fade of `PICTURE_FADE_MS` (`is-revealing`
 * while it runs), or at once when motion is reduced. Nothing stands in for the
 * picture but the drawn paper: maps stay lossless.
 *
 * The first time a player enters a map (R-115, `useMapReveal.ts`) its paper lies
 * over the pictures instead, and is what fades: they show at once under it.
 *
 * The classes are set on the element directly, not through React.
 *
 * PLAYER-SAFE: no imports from the editor or viewer.
 */
import type { MapDocument } from "../content/schema";

/** Whether every picture of a map, or its small copy, has been shown before. */
export const isKnown = ({ layers }: Pick<MapDocument, "layers">, known: ReadonlySet<string>) =>
  layers.every((l) => known.has(l.src) || (!!l.small && known.has(l.small)));

/** On an outline, its label and a chart paper: animate state changes. Never under reduced motion. */
export const EASED_CLASS = "atlas-canvas-eased";
export const PICTURE_FADE_MS = 250;
/** Every canvas map picture. */
export const PICTURE_CLASS = "atlas-canvas-picture";
/** Not loaded yet: hidden, the paper shows. */
export const PICTURE_PENDING = "is-pending";
/** Fading in; removed when the fade is over. */
export const PICTURE_REVEALING = "is-revealing";
/** The class a canvas picture is created with. */
export const PICTURE_START_CLASS = `${PICTURE_CLASS} ${PICTURE_PENDING}`;

/** Take a pending picture out of hiding: a fade, or at once (reduced motion). */
export function revealPicture(el: Element, motion: boolean): void {
  if (!el.classList.contains(PICTURE_PENDING)) return;
  if (motion) {
    // Added with the change it animates, so the transition applies to it.
    el.classList.add(PICTURE_REVEALING);
    setTimeout(() => el.classList.remove(PICTURE_REVEALING), PICTURE_FADE_MS + 50);
  }
  el.classList.remove(PICTURE_PENDING);
}

/**
 * A picture has loaded: show it once it has decoded (an `<img>` that can say
 * so), then call `then`.
 */
export function showLoadedPicture(el: Element, motion: () => boolean, then?: () => void): void {
  const show = () => {
    revealPicture(el, motion());
    then?.();
  };
  const decode = (el as Partial<HTMLImageElement>).decode;
  if (typeof decode !== "function") return show();
  decode.call(el).then(show, show);
}
