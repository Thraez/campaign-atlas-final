import { describe, expect, it } from "vitest";
import { childToParent, frameOutline, mapToOcean } from "@/atlas/ocean/mapTree";
import type { Point } from "@/atlas/content/schema";
import {
  corners,
  dragCorner,
  drawnRect,
  matchPoints,
  turnHandle,
  turnTo,
  type Rect,
} from "@/editor/model/rect";

const near = (a: Point, b: Point) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};
const rect: Rect = { x: 100, y: 50, width: 80, height: 40, rotation: 30 };

describe("Align's rectangle", () => {
  it("has the corners the canvas draws", () => {
    frameOutline(rect)!.forEach((p, i) => near(corners(rect)[i], p));
  });

  it.each([0, 1, 2, 3])(
    "dragging corner %i keeps the opposite one and follows the pointer",
    (i) => {
      const c = corners(rect);
      const out: Point = [c[i][0] * 2 - c[(i + 2) % 4][0], c[i][1] * 2 - c[(i + 2) % 4][1]];
      for (const keep of [true, false]) {
        const r = dragCorner(rect, i, out, keep);
        near(corners(r)[(i + 2) % 4], c[(i + 2) % 4]);
        near(corners(r)[i], out);
        expect(r.width).toBeCloseTo(160);
      }
    },
  );

  it("never turns inside out", () => {
    const r = dragCorner(rect, 2, corners(rect)[0], true);
    expect(r.width).toBeGreaterThan(0);
    expect(r.width / r.height).toBeCloseTo(2);
  });

  it("turns to the pointer, in steps of 15 when snapping", () => {
    expect(turnTo(rect, turnHandle(rect, 10), false).rotation).toBeCloseTo(30);
    expect(
      turnTo({ ...rect, rotation: 37 }, turnHandle({ ...rect, rotation: 37 }, 10), true).rotation,
    ).toBe(30);
  });

  it("draws in any direction with the map's proportions", () => {
    expect(drawnRect([10, 10], [50, 12], 2)).toMatchObject({ x: 10, y: 10, width: 40, height: 20 });
    expect(drawnRect([50, 50], [10, 40], 2)).toMatchObject({ x: 10, y: 30, width: 40 });
  });

  it("matches two points of the map to two points under it", () => {
    const size = { width: 800, height: 400 };
    const at = (r: Rect, p: Point) => childToParent(r, size, p);
    const [m1, m2]: Point[] = [
      [100, 100],
      [700, 300],
    ];
    const [b1, b2]: Point[] = [
      [400, 400],
      [200, 700],
    ];
    const r = matchPoints(rect, at(rect, m1), b1, at(rect, m2), b2)!;
    near(at(r, m1), b1);
    near(at(r, m2), b2);
    // The same rectangle as an ocean placement lands the same.
    near(mapToOcean({ map: "m", ...r, scale: r.width / 800 }, size, m1), b1);
    expect(matchPoints(rect, b1, b1, b1, b2)).toBeNull();
  });
});
