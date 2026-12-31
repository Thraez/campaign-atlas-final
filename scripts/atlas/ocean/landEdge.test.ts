/** `blend: { into: land }` (R-125, ADR-0009): a picture's edge fades into the map round it. */
import { describe, expect, it } from "vitest";
import { applyBlend } from "./blendPicture";
import {
  fadingGround,
  landEdge,
  softEdge,
  type FadingMap,
  type Ground,
  type Sides,
} from "./landEdge";
import { landRecipe, type LandRecipe } from "./recipe";

const W = 400;
const H = 300;
const ALL: Sides = { left: true, top: true, right: true, bottom: true };
const USUAL = landRecipe({ into: "land" })!;
const ground = (sides: Sides): Ground => {
  const at = { x: 0, y: 0, width: W, height: H };
  return { width: W, height: H, at, sides, wraps: false };
};
const edge = (recipe: Partial<LandRecipe> = {}, sides = ALL, seed = 7) =>
  landEdge(W, H, { ...USUAL, ...recipe }, ground(sides), seed);
const at = (a: Float32Array, x: number, y: number) => a[y * W + x];
/** The least and the most of a row or a column. */
const range = (a: Float32Array, on: (x: number, y: number) => boolean) => {
  const some = [...a].filter((_, i) => on(i % W, Math.floor(i / W)));
  return [Math.min(...some), Math.max(...some)];
};
const rim = (x: number, y: number) => x === 0 || y === 0 || x === W - 1 || y === H - 1;

describe("the opacity of the edge", () => {
  it("is exactly 0 all along the outer pixel, whatever the settings, and 1 in the middle", () => {
    for (const recipe of [{}, { coast: 0 }, { coast: 1 }, { fade: 0.3, coast: 1 }, { fade: 0 }]) {
      const { alpha, glow } = edge(recipe);
      expect(range(alpha, rim)).toEqual([0, 0]);
      expect(at(alpha, W / 2, H / 2)).toBe(1);
      expect(glow.some((v) => v !== 0)).toBe(false);
    }
  });

  it("past the strip it is whole, and in it uneven", () => {
    const { alpha } = edge();
    const strip = USUAL.fade * W;
    const inside = (x: number, y: number) => Math.min(x, y, W - 1 - x, H - 1 - y) > strip;
    expect(range(alpha, inside)).toEqual([1, 1]);
    const [least, most] = range(alpha, (x, y) => x === Math.round(strip / 2) && Math.abs(y - H / 2) < 80); // prettier-ignore
    expect(most - least).toBeGreaterThan(0.2);
    const straight = edge({ coast: 0 }).alpha;
    const [a, b] = range(straight, (x, y) => x === Math.round(strip / 2) && Math.abs(y - H / 2) < 80); // prettier-ignore
    expect(a).toBe(b);
  });

  it("the same picture gets the same edge, another one another", () => {
    const bytes = (seed: number) => Buffer.from(edge({}, ALL, seed).alpha.buffer);
    expect(bytes(7).equals(bytes(7))).toBe(true);
    expect(bytes(7).equals(bytes(8))).toBe(false);
  });

  it("only the sides picked fade, and only there the border is cut off", () => {
    const { alpha } = edge({ trim: 0.05 }, { left: true, top: false, right: false, bottom: false });
    expect(range(alpha, (x) => x < 20)).toEqual([0, 0]);
    expect(range(alpha, (x) => x > 20 + USUAL.fade * W)).toEqual([1, 1]);
  });

  it("a shape left out is clear, and the picture comes back round it", () => {
    const leaveOut: LandRecipe["leaveOut"] = [[[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]]; // prettier-ignore
    const { alpha } = edge({ leaveOut });
    expect(range(alpha, (x, y) => x >= 160 && x < 240 && y >= 120 && y < 180)).toEqual([0, 0]);
    expect(at(alpha, 100, 150)).toBe(1);
  });
});

type Layer = FadingMap["layers"][number];
const layer = (x: number, y: number, width: number, height: number, rotation?: number): Layer => ({ x, y, width, height, rotation }); // prettier-ignore
/** The edge of each picture of a map, its file with `by` times as many pixels as it has on the map. */
const edgesOf = (map: FadingMap, recipe: Partial<LandRecipe> = {}, by: number[] = []) =>
  map.layers.map((l, i) => {
    const [w, h] = [l.width, l.height].map((v) => Math.round(v * (by[i] ?? 1)));
    const { alpha } = landEdge(w, h, { ...USUAL, ...recipe }, fadingGround(map, l), 7);
    return (x: number, y: number) => {
      const [px, py] = [(x / l.width) * (w - 1), (y / l.height) * (h - 1)].map(Math.round);
      return alpha[py * w + px];
    };
  });

describe("what fades", () => {
  const sidesOf = (map: FadingMap) =>
    map.layers.map((l) => {
      const { sides } = fadingGround(map, l);
      return (["left", "top", "right", "bottom"] as const).filter((k) => sides[k]).join(" ");
    });
  const of = (...layers: Layer[]): FadingMap => ({ width: 400, height: 300, layers });

  it("one picture: all four sides, wherever it lies", () => {
    expect(sidesOf(of(layer(50, 50, 100, 100, 30)))).toEqual(["left top right bottom"]);
  });

  it("several: the map's own border, so no seam shows; not one that is turned", () => {
    const [left, right, inner, turned] = edgesOf(of(layer(0, 0, 200, 300), layer(200, 0, 200, 300), layer(100, 100, 50, 50), layer(300, 0, 50, 50, 10))); // prettier-ignore
    expect([left(0, 150), left(100, 0), right(200, 150), right(100, 300)]).toEqual([0, 0, 0, 0]);
    expect([left(200, 150), right(0, 150), inner(0, 0), inner(50, 50)]).toEqual([1, 1, 1, 1]);
    expect(turned(0, 0)).toBe(1);
  });

  it("two side by side meet without a step, whatever sizes they and their files have", () => {
    const map = of(layer(0, 0, 300, 300), layer(300, 0, 100, 300));
    const [left, right] = edgesOf(map, { coast: 1 }, [1, 2.5]);
    const steps = [];
    const seen = new Set<number>();
    for (let y = 0; y <= 48; y++) {
      steps.push(Math.abs(left(300, y) - right(0, y)));
      seen.add(left(300, y));
    }
    // One of the files is coarser, so a pixel's worth may differ.
    expect(Math.max(...steps)).toBeLessThan(0.06);
    expect(seen.size).toBeGreaterThan(20);
  });

  it("a map that goes round doesn't fade at its left and right, and its strip closes there", () => {
    const alone = { ...of(layer(0, 0, 400, 300)), wrapX: true };
    const two = { ...of(layer(0, 0, 200, 300), layer(200, 0, 200, 300)), wrapX: true };
    expect(sidesOf(alone)).toEqual(["top bottom"]);
    expect(sidesOf(two)).toEqual(["top bottom", "top bottom"]);
    // A picture alone that doesn't go all the way round has ends.
    expect(sidesOf({ ...of(layer(50, 0, 100, 100)), wrapX: true })).toEqual(["left top right bottom"]); // prettier-ignore
    for (const map of [alone, two]) {
      const all = edgesOf(map, { coast: 1 });
      const last = all[all.length - 1];
      expect(all[0](0, 150)).toBe(1);
      for (let y = 0; y <= 48; y++)
        expect(Math.abs(all[0](0, y) - last(map.layers[all.length - 1].width, y))).toBeLessThan(0.01); // prettier-ignore
    }
  });
});

describe("the same edge for a browser", () => {
  const alone = (): FadingMap => ({ width: W, height: H, layers: [layer(0, 0, W, H)] });
  const soft = (map: FadingMap, recipe: Partial<LandRecipe> = {}) =>
    softEdge(map, map.layers[0], { ...USUAL, ...recipe });

  it("starts and ends where a straight one does", () => {
    for (const recipe of [{}, { trim: 0.05 }, { fade: 0.5, trim: 0.1 }]) {
      const { x, y } = soft(alone(), recipe)!;
      const { alpha } = edge({ ...recipe, coast: 0 });
      for (const [[from, to], size, along] of [
        [x, W, (n: number) => at(alpha, n, H / 2)],
        [y, H, (n: number) => at(alpha, W / 2, n)],
      ] as const) {
        expect(along(Math.max(0, Math.floor(from * size) - 1))).toBe(0);
        expect(along(Math.round(((from + to) / 2) * size))).toBeCloseTo(0.5, 1);
        expect(along(Math.ceil(to * size) + 1)).toBeCloseTo(1, 2);
      }
    }
  });

  it("is not there for several pictures, or for a map that goes round", () => {
    const map = alone();
    expect(soft({ ...map, layers: [layer(0, 0, 200, H), layer(200, 0, 200, H)] })).toBeUndefined();
    expect(soft({ ...map, wrapX: true })).toBeUndefined();
  });
});

describe("a picture always shows", () => {
  it("a very long one, on its own or under others, is whole along its middle", () => {
    for (const layers of [
      [layer(0, 0, 4000, 200)],
      [layer(0, 0, 2000, 200), layer(2000, 0, 2000, 200)],
    ]) {
      // prettier-ignore
      const [first] = edgesOf({ width: 4000, height: 200, layers }, { fade: 0.5 }, [0.38, 0.38]);
      expect(first(1000, 100)).toBe(1);
      expect(first(1000, 0)).toBe(0);
    }
  });

  it("one of which nothing would show is an error, not an empty picture", () => {
    const long = { width: 4000, height: 200, layers: [layer(0, 0, 4000, 200)] };
    expect(() => edgesOf(long, { trim: 0.03 }, [0.38])).toThrow(/nothing of it is left/);
    expect(() => edge({ leaveOut: [[[0, 0], [1, 0], [1, 1], [0, 1]]] })).toThrow(/nothing of it/); // prettier-ignore
  });
});

it("on a picture: its own transparency stays, what fades whole is zeroed, the rest keeps its colour", () => {
  // Larger than the edge was worked out at, as a big town is.
  const [w, h] = [W * 2, H * 2];
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([90, 80, 60, i % w < w / 2 ? 255 : 0], i * 4);
  applyBlend({ data, width: w, height: h }, edge());
  const px = (x: number, y: number) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  for (let x = 0; x < w; x++) expect([...px(x, 0), ...px(x, h - 1)]).toEqual(Array(8).fill(0));
  for (let y = 0; y < h; y++) expect(px(0, y)).toEqual([0, 0, 0, 0]);
  expect(px(300, 300)).toEqual([90, 80, 60, 255]);
  // Clear in the picture itself, as under fog: nothing comes back.
  for (let y = 0; y < h; y++) expect(px(w / 2 + 20, y)).toEqual([0, 0, 0, 0]);
  const half = px(24, 300);
  expect(half[3]).toBeGreaterThan(0);
  expect(half[3]).toBeLessThan(255);
  expect(half.slice(0, 3)).toEqual([90, 80, 60]);
});
