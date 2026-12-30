/**
 * The wheel as one movement (R-123). Leaflet zooms a wheel in steps: each batch of events is
 * a 250 ms transition that slows to a stop, and what comes meanwhile is lost. Here every
 * event adds to what is left to zoom, and each frame takes a part of that, about the pointer:
 * notches run into each other, and a trackpad follows the fingers.
 *
 * It is one Leaflet zoom (zoomstart, a zoom and a move every frame, zoomend) for as long as
 * it runs. When it passes the point where another map takes over, it ends that zoom, which
 * hands off (`ZoomHandoff`), and goes on in the new view's pixels with what is left.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import L from "leaflet";

/** What is left shrinks to a third in this time. */
const EASE_MS = 75;
/** Less than this many levels left is the end of it. */
const REST = 0.004;
/** The longest frame that counts in full, so a hiccup is not a jump. */
const MAX_FRAME_MS = 50;
/** Not two handoffs closer than this, whatever `crossed` says. */
const BETWEEN_MS = 100;

type Moving = L.Map & {
  _stop(): void;
  _animatingZoom?: boolean;
  _moveStart(zoom: boolean, noMoveStart: boolean): void;
  _move(center: L.LatLng, zoom: number): void;
  _moveEnd(zoom: boolean): void;
  _limitZoom(zoom: number): number;
};

export interface WheelGlideHooks {
  /** Whether the canvas belongs in another view by now, zooming this way about this spot. */
  crossed?: (at: L.Point, direction: "in" | "out") => boolean;
  /** It goes on after a handoff, still the user's. */
  resumed?: () => void;
}

export class WheelGlide {
  private map: Moving;
  private left = 0;
  private at = new L.Point(0, 0);
  private frame = 0;
  private last = 0;
  private handedOffAt = -Infinity;
  /** The centre, kept here: a map that was dragged gives it back rounded, which adds up. */
  private center: L.LatLng | null = null;
  /** Between its own zoomstart and zoomend. */
  private zooming = false;
  /** Its own events are being sent. */
  private sending = false;

  constructor(
    map: L.Map,
    private hooks: WheelGlideHooks = {},
  ) {
    this.map = map as Moving;
    map.on("zoomstart movestart", this.onOther);
    map.getContainer().addEventListener("pointerdown", this.stop, true);
    map.getContainer().addEventListener("touchstart", this.stop, { capture: true, passive: true });
  }

  destroy() {
    this.cancel();
    this.map.off("zoomstart movestart", this.onOther);
    this.map.getContainer().removeEventListener("pointerdown", this.stop, true);
    this.map.getContainer().removeEventListener("touchstart", this.stop, true);
  }

  /** Zooms `levels` more (out: less than 0) about a spot on screen. */
  add(levels: number, at: L.Point) {
    if (Math.sign(levels) !== Math.sign(this.left)) this.left = 0;
    this.left += levels;
    this.at = at;
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.step);
  }

  /** Something else moves the map: that wins. */
  private onOther = () => {
    if (!this.sending) this.cancel();
  };

  /** A press ends the zoom where it is. */
  private stop = () => {
    const was = this.zooming;
    this.cancel();
    if (was) this.send(() => this.map._moveEnd(true));
  };

  private cancel() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.left = 0;
    this.zooming = false;
  }

  private send(what: () => void) {
    this.sending = true;
    try {
      what();
    } finally {
      this.sending = false;
    }
  }

  private step = (time: number) => {
    const map = this.map;
    this.frame = 0;
    // A button's or a pinch's zoom first runs out.
    if (map._animatingZoom) {
      this.last = time;
      this.frame = requestAnimationFrame(this.step);
      return;
    }
    const dt = Math.min(MAX_FRAME_MS, Math.max(1, time - this.last));
    this.last = time;
    const from = map.getZoom();
    // Only as far as the limit, so that it slows down to it as it does to any other stop.
    const end = map._limitZoom(from + this.left);
    const part = Math.abs(end - from) < REST ? 1 : 1 - Math.exp(-dt / EASE_MS);
    const to = part === 1 ? end : from + (end - from) * part;
    const done = part === 1;
    const direction = this.left > 0 ? "in" : "out";
    this.left = done ? 0 : end - to;
    if (to !== from) {
      this.send(() => {
        if (!this.zooming) {
          this.zooming = true;
          this.center = null;
          map._stop();
          map._moveStart(true, false);
        }
        // Not Leaflet's `setZoomAround`: that rounds to whole pixels, which shakes.
        const off = this.at.subtract(map.getSize().divideBy(2)).multiplyBy(1 - 2 ** (from - to));
        const center = this.center ?? map.getCenter();
        this.center = map.unproject(map.project(center, from).add(off), from);
        map._move(this.center, to);
      });
    }
    const crossed =
      !done && time - this.handedOffAt > BETWEEN_MS && !!this.hooks.crossed?.(this.at, direction);
    if ((done || crossed) && this.zooming) {
      this.zooming = false;
      if (crossed) this.handedOffAt = time;
      this.send(() => map._moveEnd(true));
      if (crossed) this.hooks.resumed?.();
    }
    if (!done) this.frame = requestAnimationFrame(this.step);
  };
}
