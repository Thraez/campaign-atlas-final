/**
 * Where a map lies on the map it sits in: the one transform the canvas draws by and the player
 * rules test by (R-124), so what is judged is what is drawn. Pure, and it imports only types:
 * `mapTree.ts`, the resolver and the scripts all read it.
 *
 * Rotation is in degrees, clockwise on screen, about the centre of the scaled rectangle.
 */
import type { MapFrame, Point } from "../content/schema";

/** A map's pixel size: all the geometry needs of a child or a top-level map. */
export interface MapSize {
  width: number;
  height: number;
}

function rotateAbout(p: Point, c: Point, degrees: number): Point {
  if (!degrees) return [p[0], p[1]];
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * cos - dy * sin, c[1] + dx * sin + dy * cos];
}

/** A rectangle at (x, y) of size w x h, turned `rotation` about its centre; maps unrotated-rect points out and back. */
export function toOuter(
  x: number,
  y: number,
  w: number,
  h: number,
  rotation: number,
  local: Point,
): Point {
  return rotateAbout([x + local[0], y + local[1]], [x + w / 2, y + h / 2], rotation);
}
export function toLocal(
  x: number,
  y: number,
  w: number,
  h: number,
  rotation: number,
  outer: Point,
): Point {
  const p = rotateAbout(outer, [x + w / 2, y + h / 2], -rotation);
  return [p[0] - x, p[1] - y];
}

/**
 * The child's rectangle in its frame: as large as fits, centred. One scale both ways, so the
 * picture keeps its shape, and a zoom handoff (which has one scale too) moves nothing (R-123).
 * A frame has the child's shape but for rounding; `buildMapTree` warns about any other.
 */
export function rectInFrame(frame: MapFrame, child: MapSize) {
  const scale = Math.min(frame.width / child.width, frame.height / child.height);
  const w = child.width * scale;
  const h = child.height * scale;
  return {
    x: frame.x + (frame.width - w) / 2,
    y: frame.y + (frame.height - h) / 2,
    w,
    h,
    scale,
  };
}

/** A child map's pixel to the parent's pixels. */
export function childToParent(frame: MapFrame, child: MapSize, point: Point): Point {
  const { x, y, w, h, scale } = rectInFrame(frame, child);
  return toOuter(x, y, w, h, frame.rotation ?? 0, [point[0] * scale, point[1] * scale]);
}

/**
 * The frame's corners in the parent's pixels. The pivot of `rotation`
 * (degrees, clockwise on screen) isn't fixed by ADR-0003 yet, so a rotated
 * frame is tested twice, turned about its centre (first: as the canvas draws
 * it) and about its top-left corner; what hides either hides the child (fail
 * closed). Null for a frame that can't be placed.
 */
export function frameQuads(frame: MapFrame): Point[][] | null {
  const { x, y, width, height, rotation } = frame;
  const nums = [x, y, width, height, rotation ?? 0];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (width <= 0 || height <= 0) return null;
  const rect: Point[] = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
  const turns = ((rotation ?? 0) % 360) + 0;
  if (turns === 0) return [rect];
  const rad = (turns * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const turn = (cx: number, cy: number): Point[] =>
    rect.map(([px, py]) => [
      cx + (px - cx) * cos - (py - cy) * sin,
      cy + (px - cx) * sin + (py - cy) * cos,
    ]);
  return [turn(x + width / 2, y + height / 2), turn(x, y)];
}
