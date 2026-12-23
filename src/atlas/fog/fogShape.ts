/**
 * What makes a fog shape (a reveal or a conceal) usable. A shape with no area
 * hides or shows nothing, so the DM's fog would silently not apply. One rule
 * for the v1 loader (`scripts/atlas/loadWorldConfig.ts`), the v2 validators
 * and the fog editor. Pure, and no `@/` imports, so `scripts/` can use it.
 */
import type { Point } from "../content/schema";

/** True when every point lies on the line through the first two distinct
 *  points. (Not a shoelace test: a self-crossing shape can sum to 0 area.) */
function allOnOneLine(points: readonly Point[]): boolean {
  const [ax, ay] = points[0];
  const b = points.find(([x, y]) => x !== ax || y !== ay);
  if (!b) return true;
  const [bx, by] = b;
  return points.every(([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) === 0);
}

/** Why a fog shape can't be used, or null when it can. */
export function fogShapeProblem(points: readonly Point[]): string | null {
  if (points.length < 3) return "needs at least 3 points";
  if (new Set(points.map(([x, y]) => `${x},${y}`)).size < 3) {
    return "needs at least 3 distinct points";
  }
  if (allOnOneLine(points)) return "has no area (its points are all on one line)";
  return null;
}

/** The shape as it is saved: whole pixels. */
export function roundFogShape(points: readonly Point[]): Point[] {
  return points.map(([x, y]) => [Math.round(x), Math.round(y)] as Point);
}
