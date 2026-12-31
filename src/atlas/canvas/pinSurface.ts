/**
 * The marks of many pins painted on one canvas while the map zooms (R-123). As elements each is
 * restyled and put in its layer again for every frame, which with 200 pins on a map took three
 * quarters of a slow device's time. Painted, they are one picture. `PinLayer` says which
 * marks and when; once the map stands still the elements are back.
 *
 * A mark is painted from the same drawing as the element's (`pinSvg`), so the two look alike.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { pinSvg, type PinPreset } from "../pins/presets";
import type { Viewport } from "../ocean/zoomHandoff";

/** The box of a pin's mark, and where in it the pin's spot is: as in `src/index.css`. */
const BOX = 44;
const SPOT = [22, 32] as const;

export interface PaintedPin {
  mark: CanvasImageSource;
  /** Its spot on screen. */
  x: number;
  y: number;
  opacity: number;
}

export interface PinSurface {
  /** The picture of a mark, or nothing while it is being made. */
  markOf(style: Pick<PinPreset, "color" | "shape">, dim: boolean): CanvasImageSource | undefined;
  /** Paints these pins, the last on top, and nothing else. */
  paint(pins: PaintedPin[], screen: Viewport, pane: { x: number; y: number }): void;
  clear(): void;
  remove(): void;
}

/** Nothing where the browser can't leave an element's insides out, or has no canvas (tests). */
export function pinSurface(pane: HTMLElement): PinSurface | null {
  if (!globalThis.CSS?.supports?.("content-visibility", "hidden")) return null;
  const el = document.createElement("canvas");
  const to = el.getContext("2d");
  if (!to) return null;
  el.className = "atlas-pins-painted";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  pane.appendChild(el);
  const marks = new Map<string, HTMLCanvasElement | undefined>();

  return {
    markOf({ color, shape }, dim) {
      if (color.includes("var(")) return undefined; // known only on the page
      const ratio = window.devicePixelRatio || 1;
      const key = `${color} ${shape} ${dim} ${ratio}`;
      if (!marks.has(key)) {
        marks.set(key, undefined);
        void drawMark(pinSvg({ color, shape }, { dim }), ratio).then(
          (mark) => marks.set(key, mark),
          () => {}, // its pins stay elements
        );
      }
      return marks.get(key);
    },
    paint(pins, { width, height }, { x, y }) {
      const ratio = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (el.width !== w || el.height !== h) {
        [el.width, el.height] = [w, h];
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
      }
      el.style.transform = `translate3d(${-x}px, ${-y}px, 0)`;
      to.setTransform(1, 0, 0, 1, 0, 0);
      to.clearRect(0, 0, w, h);
      to.setTransform(w / width, 0, 0, h / height, 0, 0);
      for (const p of pins) {
        to.globalAlpha = p.opacity;
        to.drawImage(p.mark, p.x - SPOT[0], p.y - SPOT[1], BOX, BOX);
      }
      el.hidden = false;
    },
    clear() {
      el.hidden = true;
      el.width = el.height = 0; // gives its memory back
    },
    remove() {
      el.remove();
    },
  };
}

async function drawMark(svg: string, ratio: number): Promise<HTMLCanvasElement> {
  const holder = document.createElement("div");
  holder.innerHTML = svg;
  const drawing = holder.querySelector("svg")!;
  drawing.style.filter = "none"; // the shadow is the one below
  const w = Number(drawing.getAttribute("width"));
  const h = Number(drawing.getAttribute("height"));
  // Its picture in the size it has on this screen.
  drawing.setAttribute("width", String(w * ratio));
  drawing.setAttribute("height", String(h * ratio));
  drawing.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const picture = new Image();
  picture.src = `data:image/svg+xml,${encodeURIComponent(drawing.outerHTML)}`;
  await picture.decode();
  const mark = document.createElement("canvas");
  mark.width = mark.height = Math.round(BOX * ratio);
  const to = mark.getContext("2d")!;
  to.scale(ratio, ratio);
  // The shadow of `.atlas-pins .atlas-viewer-pin` in `src/index.css`.
  const shadow = to.createRadialGradient(BOX / 2, BOX / 2 + 2, 0, BOX / 2, BOX / 2 + 2, 13);
  shadow.addColorStop(0.45, "rgb(0 0 0 / 0.5)");
  shadow.addColorStop(1, "rgb(0 0 0 / 0)");
  to.fillStyle = shadow;
  to.fillRect(0, 0, BOX, BOX);
  to.drawImage(picture, (BOX - w) / 2, (BOX - h) / 2, w, h);
  return mark;
}
