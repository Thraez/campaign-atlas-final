// @vitest-environment node
/** R-123: from which zoom each name stands on the canvas, and each pin shows. */
import { describe, expect, it } from "vitest";
import type { Box } from "@/atlas/canvas/canvasGeometry";
import { lastOverlap, nameStarts, nameSteps, pinSeen, type NameSpot } from "@/atlas/canvas/names";
import type { Point } from "@/atlas/content/schema";

/** The same numbers every run, 0 to 1. */
function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}
const overlap = (a: Box, b: Box) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
const moved = (b: Box, [x, y]: Point): Box => ({
  minX: b.minX + x,
  minY: b.minY + y,
  maxX: b.maxX + x,
  maxY: b.maxY + y,
});
const spot = (key: string, x: number, over: Partial<NameSpot> = {}): NameSpot => ({
  key,
  mapId: "isle",
  depth: 0,
  at: [x, 0],
  box: { minX: -50, minY: -10, maxX: 50, maxY: 10 },
  priority: 5,
  mode: "auto",
  from: -10,
  to: Infinity,
  ...over,
});

describe("lastOverlap", () => {
  const box: Box = { minX: -50, minY: -10, maxX: 50, maxY: 10 };
  it("is the scale from which two boxes lie clear of each other", () => {
    expect(lastOverlap(box, box, 100, 0)).toBe(1);
    expect(lastOverlap(box, box, -100, 0)).toBe(1);
    expect(lastOverlap(box, box, 100, 100)).toBeCloseTo(0.2); // clear above first
  });
  it("on one spot: always, or never", () => {
    expect(lastOverlap(box, box, 0, 0)).toBe(Infinity);
    expect(lastOverlap(box, moved(box, [0, 20]), 0, 0)).toBe(0);
    expect(lastOverlap(box, moved(box, [0, 20]), 100, 0)).toBe(0);
  });
  it("agrees with looking at every scale", () => {
    const d = dice(1);
    const some = (n: number) => (d() - 0.5) * n;
    for (let i = 0; i < 300; i++) {
      const [a, b] = [0, 1].map(() => {
        const [x, y] = [some(80), some(80)];
        return { minX: x, minY: y, maxX: x + 5 + d() * 90, maxY: y + 5 + d() * 30 };
      });
      const [dx, dy] = [some(40), some(40)];
      const end = lastOverlap(a, b, dx, dy);
      for (let k = 0.01; k < 200; k *= 1.07)
        if (k >= end) expect(overlap(a, moved(b, [k * dx, k * dy]))).toBe(false);
      if (end > 0 && end < Infinity) {
        const k = end * (1 - 1e-9);
        expect(overlap(a, moved(b, [k * dx, k * dy]))).toBe(true);
      }
    }
  });
});

describe("which name goes first", () => {
  const starts = (...spots: NameSpot[]) => Object.fromEntries(nameStarts(spots));
  it("the more important one stands from the start, the other once there is room", () => {
    expect(starts(spot("a", 0), spot("b", 100, { priority: 9 }))).toEqual({ a: 0, b: -10 });
  });
  it("one set to always goes first, then importance, then the outer map", () => {
    expect(starts(spot("a", 0, { mode: "always", priority: 1 }), spot("b", 100, { priority: 9 })).a).toBe(-10); // prettier-ignore
    const inner = spot("a", 0, { mapId: "town", depth: 1 });
    expect(starts(inner, spot("b", 100))).toEqual({ a: 0, b: -10 });
    expect(starts(spot("b", 100), spot("a", 0))).toEqual({ a: -10, b: 0 });
  });
  it("a name that grows is given way to as large as it is at that zoom", () => {
    const least: Box = { minX: -30, minY: -6, maxX: 30, maxY: 6 };
    const grows = (from: number, to: number) => ({ priority: 9, grows: { least, from, to } });
    const start = (from: number, to: number) =>
      nameStarts([spot("a", 0, grows(from, to)), spot("b", 1)]).get("b")!;
    expect(start(20, 22)).toBeCloseTo(Math.log2(80), 6); // still at its least
    expect(start(0, 2)).toBeCloseTo(Math.log2(100), 6); // at its full size
    const between = start(5, 8);
    expect(between).toBeGreaterThan(Math.log2(80));
    expect(between).toBeLessThan(Math.log2(100));
    // Just clear there: the two halves are as wide as the ground between them.
    const t = (2 ** (between - 5) - 1) / 7;
    expect(2 ** between).toBeCloseTo(50 + 30 + 20 * t, 1);
  });
  it("one for the pointer only never stands, and is in no one's way", () => {
    for (const mode of ["hover", "never"] as const)
      expect(starts(spot("a", 0, { mode, priority: 9 }), spot("b", 1))).toEqual({
        a: Infinity,
        b: -10,
      });
  });
  it("gives way to the pin of a name that stands", () => {
    const pin = { minX: -10, minY: 10, maxX: 10, maxY: 30 };
    const low = { minX: -50, minY: 12, maxX: 50, maxY: 32 };
    expect(starts(spot("a", 0, { mark: pin }), spot("b", 60, { box: low })).b).toBe(0);
    expect(starts(spot("a", 0), spot("b", 60, { box: low })).b).toBe(-10);
  });
  it("comes into the place of a name whose map has been covered", () => {
    expect(starts(spot("a", 0, { to: -3 }), spot("b", 100))).toEqual({ a: -10, b: -3 });
  });
  it("one that would be covered before there is room never stands, and blocks no one", () => {
    const all = starts(spot("a", 0), spot("b", 100, { to: 0 }), spot("c", 150, { priority: 4 }));
    expect(all.b).toBe(Infinity);
    expect(all.c).toBeCloseTo(Math.log2(100 / 150));
  });
  it("goes by how the ground lies turned on screen", () => {
    // Side by side the names are in each other's way until 1:1, one above the other until 1:5.
    const two = [spot("a", 0), spot("b", 100)];
    expect(nameStarts(two, 0).get("b")).toBe(0);
    expect(nameStarts(two, 90).get("b")).toBeCloseTo(Math.log2(0.2));
  });
  it("on a map that wraps, gives way to the copy beside it, and to its own", () => {
    const wrap: Point = [1000, 0];
    const all = starts(spot("a", 0, { wrap }), spot("b", 900, { wrap }));
    expect(all.a).toBeCloseTo(Math.log2(0.1));
    expect(all.b).toBe(0);
  });
  it("gives way to a neighbour's name by the copy beside a map, whichever of the two wraps", () => {
    const wrap: Point = [1000, 0];
    const [round, plain] = [
      { mapId: "world", wrap },
      { mapId: "isle", priority: 9 },
    ];
    expect(starts(spot("a", 0, round), spot("b", 1100, plain)).a).toBe(0);
    expect(starts(spot("a", 0, { ...round, priority: 9 }), spot("b", -900, {})).b).toBe(0);
  });
  it("a copy is in no one's way before copies show", () => {
    const wrap: Point = [1000, 0];
    const at = (wrapFrom: number) =>
      starts(spot("a", 0, { mapId: "world", wrap, wrapFrom, priority: 9 }), spot("b", 1100)).b;
    expect(at(-1)).toBe(0);
    expect(at(1)).toBeCloseTo(Math.log2(100 / 1100)); // only the one really there
  });
});

describe("on a whole atlas", () => {
  const TURN = 20;
  const rad = (TURN * Math.PI) / 180;
  const onScreen = ([x, y]: Point, k: number): Point => [
    k * (Math.cos(rad) * x - Math.sin(rad) * y),
    k * (Math.sin(rad) * x + Math.cos(rad) * y),
  ];
  function atlas(seed: number): NameSpot[] {
    const d = dice(seed);
    const maps = Array.from({ length: 6 }, (_, i) => {
      const from = -6 + d() * 4;
      return {
        id: `m${i}`,
        depth: i % 3,
        x: d() * 3000,
        y: d() * 2000,
        size: 100 + d() * 1500,
        from,
        to: d() < 0.4 ? from + d() * 6 : Infinity,
        wrap: i < 2,
        wrapFrom: from + d() * 5,
      };
    });
    return Array.from({ length: 90 }, (_, i) => {
      const m = maps[Math.floor(d() * maps.length)];
      const [w, h, up] = [20 + d() * 120, 12 + d() * 12, d() < 0.8 ? 30 : -6];
      return {
        key: `${m.id}/${i}`,
        mapId: m.id,
        depth: m.depth,
        at: [m.x + d() * m.size, m.y + d() * m.size] as Point,
        box: { minX: -w / 2, minY: -up - h, maxX: w / 2, maxY: -up },
        mark: d() < 0.8 ? { minX: -11, minY: -20, maxX: 11, maxY: 0 } : undefined,
        priority: Math.floor(d() * 11),
        mode: (["always", "auto", "auto", "auto", "hover"] as const)[Math.floor(d() * 5)],
        from: m.from + d(),
        to: m.to,
        ...(m.wrap && { wrap: [m.size, 0] as Point, wrapFrom: m.wrapFrom }),
      };
    });
  }
  /** The copies of a name that show at a scale: how far each lies from it, on the ground. */
  const copies = (s: NameSpot, k: number): Point[] => [
    [0, 0],
    ...(s.wrap && Math.log2(k) >= s.wrapFrom! ? ([s.wrap, [-s.wrap[0], 0]] as Point[]) : []),
  ];
  /** Whether name `a` lies on name `b`, or on its pin, with the copies of a map that wraps. */
  const clash = (a: NameSpot, b: NameSpot, k: number, withMark: boolean) =>
    copies(a, k).some((from) =>
      copies(b, k).some((to) => {
        if (a === b && from[0] === to[0]) return false;
        const p = onScreen([b.at[0] + to[0] - a.at[0] - from[0], b.at[1] - a.at[1]], k);
        const at = [b.box, ...(withMark && b.mark && a !== b ? [b.mark] : [])];
        return at.some((box) => overlap(a.box, moved(box, p)));
      }),
    );

  for (const seed of [1, 2, 3, 4, 5]) {
    it(`no two names that stand lie on each other at any zoom, and each comes as soon as it can (${seed})`, () => {
      const spots = atlas(seed);
      const starts = nameStarts(spots, TURN);
      const stands = (s: NameSpot, z: number) => z >= starts.get(s.key)! && z < s.to;
      let most = 0;
      for (let i = 0; i < 200; i++) {
        const z = -7 + i * 0.0613;
        const up = spots.filter((s) => stands(s, z));
        most = Math.max(most, up.length);
        for (const a of up)
          for (const b of up)
            if (clash(a, b, 2 ** z, false)) expect.fail(`${a.key} lies on ${b.key} at ${z}`);
      }
      expect(most).toBeGreaterThan(20);
      for (const s of spots) {
        const start = starts.get(s.key)!;
        expect(start).toBeGreaterThanOrEqual(s.from);
        if (start === s.from || start === Infinity) continue;
        const z = start - 1e-7;
        const why = spots.some((b) => (b === s || stands(b, z)) && clash(s, b, 2 ** z, true));
        expect(why || spots.some((b) => b.to === start), s.key).toBe(true);
      }
    });
  }

  it("is the same in whatever order the names come", () => {
    const spots = atlas(6);
    const sorted = (m: Map<string, number>) => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
    expect(sorted(nameStarts([...spots].reverse()))).toEqual(sorted(nameStarts(spots)));
  });
});

it("can be worked out a little at a time", () => {
  const steps = nameSteps([spot("a", 0), spot("b", 100)]);
  let n = 0;
  let r = steps.next();
  while (!r.done) [r, n] = [steps.next(), n + 1];
  expect(n).toBeGreaterThanOrEqual(2);
  expect([...r.value]).toEqual([...nameStarts([spot("a", 0), spot("b", 100)])]);
});

describe("pinSeen", () => {
  it("bigger pins show from further out, and all are whole where one can be at their map", () => {
    const at = (zoom: number) =>
      (["big", "medium", "small"] as const).map((r) => pinSeen(r, zoom, 2, false));
    expect(at(0.75)).toEqual([0, 0, 0]);
    expect(at(1.125)).toEqual([1, 0, 0]);
    expect(at(1.525)[1]).toBeCloseTo(0.5);
    expect(at(1.875)).toEqual([1, 1, 0.5]);
    expect(at(2)).toEqual([1, 1, 1]);
  });
  it("with reduced motion: there or not", () => {
    expect([1.8, 1.9].map((z) => pinSeen("small", z, 2, true))).toEqual([0, 1]);
  });
  it("on a map one can't leave they always show", () => {
    expect(pinSeen("small", -20, -Infinity, false)).toBe(1);
  });
});
