/**
 * The marks and names of many pins painted on one canvas while the map zooms (R-123). As elements
 * each is restyled and put in its layer again for every frame, which with 200 pins on a map took
 * three quarters of a slow device's time. Painted, they are one picture. `PinLayer` says which
 * pins and when; once the map stands still the elements are back.
 *
 * A mark is painted from the same drawing as the element's (`pinSvg`), and a name with the style
 * its element has on the page, so the two look alike.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { pinSvg, type PinPreset } from "../pins/presets";
import type { LabelSize } from "../pins/labelLayout";
import type { Viewport } from "../ocean/zoomHandoff";

/** The box of a pin's mark, and where in it the pin's spot is: as in `src/index.css`. */
const BOX = 44;
const SPOT = [22, 32] as const;

/** Room round a name for its shadow and arrow. */
const ROOM = 12;
/** So many names are drawn in one frame at most; the others stay elements for another. */
const NAMES_A_FRAME = 8;
/** The pictures of names kept for later, in pixels: 16 MB, some 70 names on a phone's sharp screen. */
const KEPT_PIXELS = 4_000_000;

export interface PaintedName {
  picture: HTMLCanvasElement;
  /** Its size on screen, whatever the pixel ratio is by then. */
  width: number;
  height: number;
  /** From the pin's spot to the picture's top left. */
  left: number;
  top: number;
  /** Of one that stands. */
  opacity: number;
}

export interface PaintedPin {
  mark: CanvasImageSource;
  /** How visible the mark alone is: an undiscovered pin's is dimmer. */
  look: number;
  name?: PaintedName | null;
  /** How far the name is in, 0 to 1. */
  shown: number;
  /** Its spot on screen. */
  x: number;
  y: number;
  opacity: number;
}

export interface PinSurface {
  /** The picture of a mark, or nothing while it is being made. */
  markOf(style: Pick<PinPreset, "color" | "shape">, dim: boolean): CanvasImageSource | undefined;
  /**
   * The picture of a name, as `label` shows it. Undefined while it is still to be made; null if it
   * would not get the size the browser gives it, or there is no canvas to be had.
   */
  nameOf(label: HTMLElement, text: string, size?: LabelSize): PaintedName | null | undefined;
  /** Paints these pins, the last on top, and nothing else. `at`: where the parent is on screen. */
  paint(pins: PaintedPin[], screen: Viewport, at: { x: number; y: number }): void;
  clear(): void;
  remove(): void;
}

/** Nothing where the browser can't leave an element's insides out, or has no canvas (tests). */
export function pinSurface(parent: HTMLElement): PinSurface | null {
  if (!globalThis.CSS?.supports?.("content-visibility", "hidden")) return null;
  const el = document.createElement("canvas");
  const to = el.getContext("2d");
  if (!to) return null;
  el.className = "atlas-pins-painted";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  parent.appendChild(el);
  const marks = new Map<string, HTMLCanvasElement | undefined>();
  /** The one used last at the end. */
  const names = new Map<string, PaintedName | null>();
  let kept = 0;
  const pixels = (name?: PaintedName | null) =>
    name ? name.picture.width * name.picture.height : 0;
  /** The style of the names by class, read once in a zoom: `clear` empties it. */
  const styles = new Map<string, NameStyle | null>();
  let made = 0;
  let frame: unknown;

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
    nameOf(label, text, size) {
      let style = styles.get(label.className);
      if (style === undefined) styles.set(label.className, (style = nameStyle(label)));
      if (!style || !size) return null;
      const ratio = window.devicePixelRatio || 1;
      const key = `${text} ${size.width} ${ratio} ${style.key}`;
      let name = names.get(key);
      if (name === undefined) {
        const now = document.timeline.currentTime;
        if (frame !== now) [frame, made] = [now, 0];
        if (made >= NAMES_A_FRAME) return undefined;
        made++;
        // As the page writes it: runs of spaces are one.
        name = drawName(text.replace(/\s+/g, " ").trim(), style, size, ratio);
        kept += pixels(name);
      }
      names.delete(key);
      names.set(key, name);
      for (const [old, its] of names) {
        if (kept <= KEPT_PIXELS || old === key) break;
        names.delete(old);
        kept -= pixels(its);
      }
      return name;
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
        to.globalAlpha = p.opacity * p.look;
        to.drawImage(p.mark, p.x - SPOT[0], p.y - SPOT[1], BOX, BOX);
        if (!p.name) continue;
        const { picture, width: wide, height: high, left, top, opacity } = p.name;
        to.globalAlpha = p.opacity * p.shown * opacity;
        // On whole pixels, or its letters would blur.
        const [l, t] = [p.x + left, p.y + top].map((n) => Math.round(n * ratio) / ratio);
        to.drawImage(picture, l, t, wide, high);
      }
      el.hidden = false;
    },
    clear() {
      styles.clear();
      if (el.hidden) return;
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

interface NameStyle {
  font: string;
  letterSpacing: string;
  color: string;
  lineHeight: number;
  background: string;
  border: string;
  edge: number;
  radius: number;
  padX: number;
  padY: number;
  shadow: { color: string; x: number; y: number; blur: number };
  arrow: string;
  arrowSize: number;
  /** From the pin's spot up to its lower edge. */
  up: number;
  opacity: number;
  key: string;
}

/** How the page draws this name (`.atlas-pin-label` in `src/index.css`); null if it can't be painted. */
function nameStyle(label: HTMLElement): NameStyle | null {
  const s = getComputedStyle(label);
  const before = getComputedStyle(label, "::before");
  const shadow = /^(.+\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px 0px$/.exec(s.boxShadow);
  if (!shadow) return null;
  const style = {
    font: `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`,
    letterSpacing: s.letterSpacing,
    color: s.color,
    lineHeight: parseFloat(s.lineHeight),
    background: s.backgroundColor,
    border: s.borderTopColor,
    edge: parseFloat(s.borderTopWidth),
    radius: parseFloat(s.borderTopLeftRadius),
    padX: parseFloat(s.paddingLeft),
    padY: parseFloat(s.paddingTop),
    shadow: { color: shadow[1], x: +shadow[2], y: +shadow[3], blur: +shadow[4] },
    arrow: before.borderTopColor,
    arrowSize: parseFloat(before.borderTopWidth),
    up: parseFloat(s.bottom),
    opacity: Number(s.getPropertyValue("--shown")),
  };
  return { ...style, key: JSON.stringify(style) };
}

function drawName(text: string, s: NameStyle, size: LabelSize, ratio: number): PaintedName | null {
  const picture = document.createElement("canvas");
  const to = picture.getContext("2d");
  if (!to || !("letterSpacing" in to) || !("roundRect" in to)) return null;
  const write = () => {
    to.font = s.font;
    to.fontKerning = "normal"; // also between words, as on the page
    to.letterSpacing = s.letterSpacing === "normal" ? "0px" : s.letterSpacing;
  };
  write();
  const words = to.measureText(text);
  const width = words.width + 2 * (s.padX + s.edge);
  const height = s.lineHeight + 2 * (s.padY + s.edge);
  if (!(Math.abs(width - size.width) < 1 && Math.abs(height - size.height) < 1)) return null;
  const [w, h] = [width, height].map((n) => Math.round(n * ratio) / ratio);
  picture.width = Math.ceil((w + 2 * ROOM) * ratio);
  picture.height = Math.ceil((h + 2 * ROOM) * ratio);
  to.scale(ratio, ratio);
  to.translate(ROOM, ROOM);

  // The shadow, only outside the box.
  to.save();
  to.beginPath();
  to.rect(-ROOM, -ROOM, w + 2 * ROOM, h + 2 * ROOM);
  to.roundRect(0, 0, w, h, s.radius);
  to.clip("evenodd");
  to.shadowColor = s.shadow.color;
  to.shadowOffsetX = s.shadow.x * ratio;
  to.shadowOffsetY = s.shadow.y * ratio;
  to.shadowBlur = s.shadow.blur * ratio;
  to.beginPath();
  to.roundRect(0, 0, w, h, s.radius);
  to.fill();
  to.restore();

  to.fillStyle = s.background;
  to.beginPath();
  to.roundRect(0, 0, w, h, s.radius);
  to.fill();
  to.fillStyle = s.border;
  to.beginPath();
  to.roundRect(0, 0, w, h, s.radius);
  to.roundRect(s.edge, s.edge, w - 2 * s.edge, h - 2 * s.edge, Math.max(0, s.radius - s.edge));
  to.fill("evenodd");
  to.fillStyle = s.arrow;
  to.beginPath();
  to.moveTo(w / 2 - s.arrowSize, h - s.edge);
  to.lineTo(w / 2 + s.arrowSize, h - s.edge);
  to.lineTo(w / 2, h - s.edge + s.arrowSize);
  to.fill();

  write();
  to.fillStyle = s.color;
  const [up, down] = [words.fontBoundingBoxAscent, words.fontBoundingBoxDescent].map(Math.round);
  const line = s.edge + s.padY + Math.floor((s.lineHeight - up - down) / 2) + up;
  to.fillText(text, s.edge + s.padX, line);
  return {
    picture,
    width: picture.width / ratio,
    height: picture.height / ratio,
    left: -width / 2 - ROOM,
    top: -s.up - height - ROOM,
    opacity: s.opacity,
  };
}
