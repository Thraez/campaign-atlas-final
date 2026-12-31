/**
 * From which zoom each name stands on the canvas, and each pin shows (R-123). Pure: no React, no
 * Leaflet, no DOM.
 *
 * Names give way to each other, the most important first. A name keeps its size on screen while
 * the ground under it grows, or grows far slower than that (`grows`), so two names stop overlapping at one zoom that can be worked out
 * beforehand, for the whole atlas at once. Then a name stands or not by the zoom alone: nothing
 * to work out in a pan, nothing that flickers, and the same names on both sides of a handoff.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import type { Point } from "../content/schema";
import type { PinLabelMode } from "../pins/presets";
import type { Rank } from "../pins/rank";
import type { Box } from "./canvasGeometry";
import { grownAt, ramp } from "./scene";

/** How far below its map's leave zoom a pin begins to show, and over how many levels it comes in. */
export const PIN_BEFORE: Record<Rank, number> = { big: 1.25, medium: 0.6, small: 0.25 };
const PIN_FADE = 0.25;

/**
 * How visible a pin is by its map's own zoom, 0 to 1; whole wherever that map can be the current
 * one. The map's picture, and that of a map lying over the pin, are not in it.
 */
export function pinSeen(rank: Rank, zoom: number, leave: number, step: boolean): number {
  const from = leave - PIN_BEFORE[rank];
  return ramp(zoom, from, from + PIN_FADE, step);
}

export interface NameSpot {
  key: string;
  mapId: string;
  /** How many maps its map lies in. */
  depth: number;
  /** On the ground: in the ocean's pixels, or without one in the outermost map's. */
  at: Point;
  /** The name, and its pin, in screen px round that point. Names may touch: pad for air. */
  box: Box;
  mark?: Box;
  /** `box` is its full size: it has this one up to the zoom `from`, and grows until `to`. */
  grows?: { least: Box; from: number; to: number };
  priority: number;
  mode: PinLabelMode;
  /**
   * The zooms (log2 of screen px per ground px) between which it can stand: from where its pin
   * shows, to where the picture of a map over it is whole. A map's own name: to where it has gone.
   */
  from: number;
  to: number;
  /** On a map that wraps: the way to its next copy, on the ground, and the zoom at which copies come. */
  wrap?: Point;
  wrapFrom?: number;
}

/** The scales between which `a` and `b`, `d` apart on the ground, overlap along one axis. */
function overlapAlong(a0: number, a1: number, b0: number, b1: number, d: number): [number, number] {
  const [low, high] = [a0 - b1, a1 - b0]; // where b's point must lie from a's, on screen
  if (d === 0) return low < 0 && high > 0 ? [0, Infinity] : [0, 0];
  return d > 0 ? [low / d, high / d] : [high / d, low / d];
}

/**
 * The largest scale (screen px per ground px) at which two boxes, `dx` and `dy` apart on the
 * ground, still overlap: 0 never, Infinity always.
 */
export function lastOverlap(a: Box, b: Box, dx: number, dy: number): number {
  const [x0, x1] = overlapAlong(a.minX, a.maxX, b.minX, b.maxX, dx);
  const [y0, y1] = overlapAlong(a.minY, a.maxY, b.minY, b.maxY, dy);
  const end = Math.min(x1, y1);
  return end > Math.max(0, x0, y0) ? end : 0;
}

/** The room a name takes at a zoom of the ground. */
function boxAt({ box, grows }: NameSpot, zoom: number): Box {
  return grows ? boxBetween(grows.least, box, grownAt(zoom, grows.from, grows.to)) : box;
}

/** The box `t` of the way from one to the other. */
export function boxBetween(a: Box, b: Box, t: number): Box {
  const at = (k: keyof Box) => a[k] + (b[k] - a[k]) * t;
  return { minX: at("minX"), minY: at("minY"), maxX: at("maxX"), maxY: at("maxY") };
}

/** Each round takes at least half of what is left off (`lastZoom`). */
const ROUNDS = 6;
/**
 * The largest zoom at which a name still lies on another, or on its pin's mark. It comes down from
 * where they would let go at full size: a smaller one lies within its full size, so what is found
 * is never too low.
 */
function lastZoom(a: NameSpot, b: NameSpot, onMark: boolean, dx: number, dy: number): number {
  const at = (zoom: number) =>
    Math.log2(lastOverlap(boxAt(a, zoom), onMark ? b.mark! : boxAt(b, zoom), dx, dy));
  let zoom = at(Infinity);
  if (!a.grows && (onMark || !b.grows)) return zoom;
  for (let i = 0; i < ROUNDS && Number.isFinite(zoom); i++) zoom = at(zoom);
  return zoom;
}

/** The names of one map that stand somewhere, and the room they take. */
interface Placed {
  spots: { spot: NameSpot; at: Point; start: number }[];
  /** Round their points on the ground, and round their boxes on screen. */
  ground: Box;
  around: Box;
  from: number;
  /** To the map's copies beside it. */
  wrap?: Point;
}

const NOWHERE: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
const join = (a: Box, b: Box): Box => ({
  minX: Math.min(a.minX, b.minX),
  minY: Math.min(a.minY, b.minY),
  maxX: Math.max(a.maxX, b.maxX),
  maxY: Math.max(a.maxY, b.maxY),
});

/** Whether a name can lie on any of a map's from the zoom on at which both can stand. */
function canMeet(spot: NameSpot, x: number, y: number, p: Placed): boolean {
  const k = 2 ** Math.max(spot.from, p.from);
  const { ground: g, around: r } = p;
  // Clear on one side, and the ground between them only grows.
  const clear = (gap: number, reach: number) => gap >= 0 && k * gap >= reach;
  return !(
    clear(g.minX - x, spot.box.maxX - r.minX) ||
    clear(x - g.maxX, r.maxX - spot.box.minX) ||
    clear(g.minY - y, spot.box.maxY - r.minY) ||
    clear(y - g.maxY, r.maxY - spot.box.minY)
  );
}

const before = (a: NameSpot, b: NameSpot): number =>
  Number(b.mode === "always") - Number(a.mode === "always") ||
  b.priority - a.priority ||
  a.depth - b.depth ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * The zoom from which each name stands, by key, up to its `to`; Infinity for one that never does
 * and shows only for the pointer. Each comes as soon as no more important name, nor that name's
 * pin, is in its way, and then stays. `turn`: how far the ground lies turned on screen, in degrees.
 */
export function nameStarts(spots: readonly NameSpot[], turn = 0): Map<string, number> {
  const steps = nameSteps(spots, turn);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

const ASIDE = [0, -1, 1];

/** `nameStarts` in small steps, one for each name. */
export function* nameSteps(
  spots: readonly NameSpot[],
  turn = 0,
): Generator<void, Map<string, number>, void> {
  const starts = new Map<string, number>(spots.map((s) => [s.key, Infinity]));
  const rad = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const turned = ([x, y]: Point): Point => (turn ? [cos * x - sin * y, sin * x + cos * y] : [x, y]);
  const byMap = new Map<string, Placed>();

  for (const spot of spots.filter((s) => s.mode === "always" || s.mode === "auto").sort(before)) {
    yield;
    const at = turned(spot.at);
    const wrap = spot.wrap && turned(spot.wrap);
    let start = spot.from;
    const giveWay = (
      to: NameSpot,
      dx: number,
      dy: number,
      since: number,
      until: number,
      mark = false,
    ) => {
      const end = Math.min(lastZoom(spot, to, mark, dx, dy), until);
      if (since < end) start = Math.max(start, end);
    };
    const copiesFrom = spot.wrapFrom ?? -Infinity;
    // Its own next copy is in the way too, on a map narrower than the name.
    if (wrap) giveWay(spot, wrap[0], wrap[1], copiesFrom, Infinity);
    for (const [mapId, placed] of byMap) {
      // Every copy of the one against every copy of the other; on one map only how many lie between.
      const theirs = placed.wrap;
      const pairs = (theirs ? ASIDE : [0]).flatMap((n) =>
        (wrap && mapId !== spot.mapId ? ASIDE : [0]).map((m) => {
          const by = (i: 0 | 1) => (theirs ? n * theirs[i] : 0) - (wrap ? m * wrap[i] : 0);
          return { n, m, by: [by(0), by(1)] };
        }),
      );
      for (const { n, m, by } of pairs) {
        if (!canMeet(spot, at[0] - by[0], at[1] - by[1], placed)) continue;
        for (const other of placed.spots) {
          if (start >= spot.to) break;
          const dx = other.at[0] - at[0] + by[0];
          const dy = other.at[1] - at[1] + by[1];
          const since = Math.max(
            other.start,
            n ? (other.spot.wrapFrom ?? -Infinity) : -Infinity,
            m ? copiesFrom : -Infinity,
          );
          giveWay(other.spot, dx, dy, since, other.spot.to);
          if (other.spot.mark) giveWay(other.spot, dx, dy, since, other.spot.to, true);
        }
      }
    }
    if (start >= spot.to) continue;
    starts.set(spot.key, start);
    const p = byMap.get(spot.mapId) ?? {
      spots: [],
      ground: NOWHERE,
      around: NOWHERE,
      from: Infinity,
      wrap,
    };
    p.spots.push({ spot, at, start });
    p.ground = join(p.ground, { minX: at[0], minY: at[1], maxX: at[0], maxY: at[1] });
    p.around = join(p.around, spot.mark ? join(spot.box, spot.mark) : spot.box);
    p.from = Math.min(p.from, start);
    byMap.set(spot.mapId, p);
  }
  return starts;
}
