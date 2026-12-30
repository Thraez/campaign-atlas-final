/**
 * The ground a map covers on each map above it, in that map's own pixels (R-124). The canvas draws
 * a map on all of them (ADR-0010), so the resolver (rules 4 and 9), and the editor's list of what
 * an area hides, test it on all of them. Geometry only: what hides is the resolver's to say.
 */
import { polygonContainsStrictly, polygonsTouch } from "../geometry/polygon";
import { childToParent, frameQuads, type MapSize } from "../geometry/mapPlace";
import type { MapFrame, Point } from "./schema";

/** What this needs of a map. */
export interface GroundMap extends MapSize {
  parent?: string;
  frame?: MapFrame;
  wrapX?: boolean;
  layers: readonly { x: number; y: number; width: number; height: number }[];
}

type Quad = Point[];

export interface Ground {
  /**
   * The map's frame on the upper map (both ways of turning it, and its place on the copies beside
   * an upper map that wraps), each with the frames of the maps between the two at the same place.
   * Its frame on its direct parent is not in here: `frameQuads` has that.
   */
  frames: { quad: Quad; around: Quad[] }[];
  /** Its pictures that go past its own edge; the copies beside a map that wraps always do. */
  pictures: Quad[];
}

/** What of a map lies on the ground: its frame, or only a picture that goes past its edge. */
export type GroundPart = "frame" | "picture";

/**
 * Carrying a corner through several maps rounds it a little. A quad so carried is drawn in by this
 * many pixels (and never by more than a thousandth), so a map that only shares an edge with hidden
 * ground isn't taken to lie on it.
 */
const HAIR = 1e-6;

function drawnIn(quad: Quad): Quad {
  const cx = quad.reduce((sum, p) => sum + p[0], 0) / quad.length;
  const cy = quad.reduce((sum, p) => sum + p[1], 0) / quad.length;
  const side = Math.min(
    ...quad.map((p, i) => {
      const q = quad[(i + 1) % quad.length];
      return Math.hypot(q[0] - p[0], q[1] - p[1]);
    }),
  );
  const k = 1 - Math.min(1e-3, side > 0 ? (2 * HAIR) / side : 0);
  return quad.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

/** The rectangles of the pictures a map draws past its own edge, in its own pixels. */
function picturesPastEdge({ width, height, wrapX, layers }: GroundMap): Quad[] {
  const sides = wrapX ? [0, -width, width] : [0];
  return sides.flatMap((side) =>
    layers.flatMap(({ x, y, width: w, height: h }) => {
      const [x0, x1] = [x + side, x + w + side];
      // Written so that a number that isn't one counts as past the edge.
      if (x0 >= -HAIR && y >= -HAIR && x1 <= width + HAIR && y + h <= height + HAIR) return [];
      return [[[x0, y], [x1, y], [x1, y + h], [x0, y + h]] as Quad]; // prettier-ignore
    }),
  );
}

/**
 * The map's ground on the last map of `chain`: the map itself, its parent, and so on up. Null when
 * a map on the way can't be placed, so the caller can't know and must hide it.
 */
export function groundOn(chain: readonly GroundMap[]): Ground | null {
  const upper = chain[chain.length - 1];
  /** From the pixels of `chain[from]` to the upper map's. */
  const lift = (quad: Quad, from: number): Quad => {
    let at = quad;
    for (let i = from; i < chain.length - 1; i++) {
      at = at.map((p) => childToParent(chain[i].frame!, chain[i], p));
    }
    return at;
  };
  const own: Quad[][] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const quads = chain[i].frame ? frameQuads(chain[i].frame!) : null;
    if (!quads) return null;
    own.push(quads.map((q) => lift(q, i + 1)));
  }
  const [frame, ...between] = own;
  const past = picturesPastEdge(chain[0]).map((q) => lift(q, 0));

  const ground: Ground = { frames: [], pictures: [] };
  for (const side of upper.wrapX ? [0, -upper.width, upper.width] : [0]) {
    const put = (quad: Quad) => drawnIn(quad.map(([x, y]) => [x + side, y]));
    const around = between.flat().map(put);
    if (chain.length > 2 || side !== 0) {
      for (const quad of frame) ground.frames.push({ quad: put(quad), around });
    }
    ground.pictures.push(...past.map(put));
  }
  const all = [...ground.frames.flatMap((f) => [f.quad, ...f.around]), ...ground.pictures];
  return all.flat(2).every(Number.isFinite) ? ground : null;
}

/**
 * What of the ground lies on an area hidden for its own sake (rule 9), or null. A map may be drawn
 * round a hidden area, as a kingdom is round a hidden lair; that holds for a map further in only
 * when it, and every map between, goes round the area too. A picture past an edge never does.
 */
export function groundTouches(
  { frames, pictures }: Ground,
  area: readonly Point[],
): GroundPart | null {
  const round = (quad: Quad) => polygonContainsStrictly(quad, area);
  if (frames.some((f) => polygonsTouch(f.quad, area) && ![f.quad, ...f.around].every(round))) {
    return "frame";
  }
  return pictures.some((quad) => polygonsTouch(quad, area)) ? "picture" : null;
}
