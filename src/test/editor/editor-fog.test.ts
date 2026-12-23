import { describe, expect, it } from "vitest";
import type { Point } from "@/atlas/content/schema";
import { areaUnderFog } from "@/atlas/content/resolveCampaign";
import { isLit } from "@/atlas/fog/effectiveLit";
import {
  growShape,
  litRings,
  litShare,
  paint,
  shareText,
  strokeShape,
  type FogShapes,
} from "@/editor/model/fog";

const SIZE = { width: 400, height: 300 };
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const NONE: FogShapes = { reveals: [], conceals: [] };
/** As the build decides it. */
const lit = (f: FogShapes, x: number, y: number) =>
  isLit(x, y, { mapId: "m", enabled: true, ...f });

describe("painting fog", () => {
  it("reveals over an earlier cover, which plain reveal shapes can't", () => {
    let f = paint(NONE, [box(50, 50, 250, 250)], "reveal", SIZE);
    f = paint(f, [box(100, 100, 200, 200)], "cover", SIZE);
    expect([lit(f, 75, 75), lit(f, 150, 150)]).toEqual([true, false]);
    f = paint(f, [box(120, 120, 180, 180)], "reveal", SIZE);
    expect([lit(f, 110, 110), lit(f, 150, 150), lit(f, 75, 75)]).toEqual([false, true, true]);
  });

  it("agrees with the build's fog rule everywhere after many strokes", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed / 2147483648) * n;
    };
    let f = NONE;
    const want = new Map<string, boolean>();
    const probes: Point[] = [];
    for (let x = 5.5; x < 400; x += 13) for (let y = 5.5; y < 300; y += 13) probes.push([x, y]);
    let near = 0;
    for (let i = 0; i < 60; i++) {
      const how = rnd(1) < 0.55 ? "reveal" : "cover";
      const at: Point = [rnd(400), rnd(300)];
      const r = 10 + rnd(50);
      f = paint(f, strokeShape([at], r), how, SIZE);
      for (const p of probes) {
        const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
        if (d < r - 2) want.set(`${p}`, how === "reveal");
        // Too close to a brush edge to say, until a later stroke decides it.
        else if (d < r + 2) want.delete(`${p}`);
        else if (i === 0) want.set(`${p}`, false);
      }
    }
    for (const p of probes) {
      const w = want.get(`${p}`);
      if (w === undefined) near++;
      else expect(lit(f, ...p), `${p}`).toBe(w);
    }
    expect(near).toBeLessThan(probes.length / 4);
  });

  it("a stroke round in a circle leaves its middle as it was", () => {
    const ring = strokeShape(
      Array.from({ length: 25 }, (_, i): Point => {
        const turn = (i / 24) * 2 * Math.PI;
        return [200 + 90 * Math.cos(turn), 150 + 90 * Math.sin(turn)];
      }),
      15,
    );
    const revealed = paint(NONE, ring, "reveal", SIZE);
    expect([lit(revealed, 290, 150), lit(revealed, 200, 150)]).toEqual([true, false]);
    const all = paint(NONE, [box(0, 0, 400, 300)], "reveal", SIZE);
    const covered = paint(all, ring, "cover", SIZE);
    expect([lit(covered, 290, 150), lit(covered, 200, 150)]).toEqual([false, true]);
  });

  it("never says 0% while players see a spot", () => {
    const spot = paint(NONE, [box(10, 10, 20, 20)], "reveal", SIZE);
    expect(shareText(litShare(spot, SIZE))).toBe("Less than 1%");
    expect([shareText(0), shareText(0.5), shareText(1)]).toEqual(["0%", "50%", "100%"]);
  });

  it("reads the shapes already in a file, overlapping or not", () => {
    const old = {
      reveals: [box(0, 0, 100, 100), box(50, 50, 150, 150)],
      conceals: [box(60, 60, 90, 90)],
    };
    const f = paint(old, [box(300, 200, 350, 250)], "reveal", SIZE);
    for (const [x, y] of [
      [25, 25],
      [70, 70],
      [120, 120],
      [320, 220],
      [200, 200],
    ]) {
      expect(lit(f, x, y)).toBe(lit(old, x, y) || (x === 320 && y === 220));
    }
  });

  it("keeps to the map, in whole pixels", () => {
    const f = paint(
      NONE,
      strokeShape(
        [
          [0, 0],
          [390.4, 290.6],
        ],
        30,
      ),
      "reveal",
      SIZE,
    );
    for (const [x, y] of f.reveals.flat()) {
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
      // One pixel past the right and bottom edge: see the next test.
      expect(x >= 0 && y >= 0 && x <= 401 && y <= 301).toBe(true);
    }
  });

  it("reveals an area drawn right up to any edge of the map, and covers it again", () => {
    const whole = box(0, 0, 400, 300);
    const areas: Point[][] = [
      box(300, 100, 400, 200),
      box(100, 200, 200, 300),
      box(0, 0, 100, 100),
      [[100, 100], [200, 100], [150, 300]], // prettier-ignore
      [[300, 100], [400, 150], [300, 200]], // prettier-ignore
      whole,
    ];
    const hidden = (f: FogShapes, a: Point[]) =>
      areaUnderFog(a, { mapId: "m", enabled: true, ...f });
    for (const a of areas) {
      let f = paint(NONE, growShape(a, 2), "reveal", SIZE);
      expect(hidden(f, a)).toBe(false);
      expect(litShare(f, SIZE)).toBeLessThanOrEqual(1);
      // Painted again, and saved again, it stays the same.
      expect(hidden(paint(f, [box(10, 10, 12, 12)], "cover", SIZE), box(20, 20, 60, 60))).toBe(
        hidden(f, box(20, 20, 60, 60)),
      );
      f = paint(f, [whole], "cover", SIZE);
      expect(f).toEqual(NONE);
    }
  });

  it("covers everything, and tells how much is revealed", () => {
    const half = paint(NONE, [box(0, 0, 200, 300)], "reveal", SIZE);
    expect(litShare(half, SIZE)).toBeCloseTo(0.5);
    const hole = paint(half, [box(50, 50, 150, 150)], "cover", SIZE);
    expect(litShare(hole, SIZE)).toBeCloseTo(0.5 - 1 / 12);
    expect(litRings(hole, SIZE)).toHaveLength(2);
    expect(paint(hole, [box(-5, -5, 500, 500)], "cover", SIZE)).toEqual(NONE);
  });
});
