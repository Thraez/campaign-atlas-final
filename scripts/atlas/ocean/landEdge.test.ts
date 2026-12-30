/** `blend: { into: land }` (R-125, ADR-0009): a picture's edge fades into the map round it. */
import { describe, expect, it } from "vitest";
import { applyBlend } from "./blendPicture";
import { fadingSides, landEdge, type Sides } from "./landEdge";
import { landRecipe, type LandRecipe } from "./recipe";

const W = 400;
const H = 300;
const ALL: Sides = { left: true, top: true, right: true, bottom: true };
const USUAL = landRecipe({ into: "land" })!;
const edge = (recipe: Partial<LandRecipe> = {}, sides = ALL, seed = 7) =>
  landEdge(W, H, { ...USUAL, ...recipe }, sides, seed);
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
    expect(range(alpha, (x) => x <= 20)).toEqual([0, 0]);
    expect(range(alpha, (x) => x > 20 + USUAL.fade * W)).toEqual([1, 1]);
  });

  it("a shape left out is clear, and the picture comes back round it", () => {
    const leaveOut: LandRecipe["leaveOut"] = [[[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]]; // prettier-ignore
    const { alpha } = edge({ leaveOut });
    expect(range(alpha, (x, y) => x >= 160 && x < 240 && y >= 120 && y < 180)).toEqual([0, 0]);
    expect(at(alpha, 100, 150)).toBe(1);
  });
});

describe("which sides fade", () => {
  const layer = (x: number, y: number, width: number, height: number, rotation?: number) =>
    ({ id: `${x} ${y}`, src: "a.png", x, y, width, height, rotation }) as never;
  const sidesOf = (...layers: never[]) => {
    const map = { width: 400, height: 300, layers };
    return layers.map((l) => {
      const s = fadingSides(map, l);
      return (["left", "top", "right", "bottom"] as const).filter((k) => s[k]).join(" ");
    });
  };

  it("one picture: all four, wherever it lies", () => {
    expect(sidesOf(layer(50, 50, 100, 100, 30))).toEqual(["left top right bottom"]);
  });

  it("several: those on the map's own border, so no seam shows; none of one that is turned", () => {
    expect(sidesOf(layer(0, 0, 200, 300), layer(200, 0, 200, 300))).toEqual([
      "left top bottom",
      "top right bottom",
    ]);
    expect(sidesOf(layer(0, 0, 400, 300), layer(100, 100, 50, 50))).toEqual([
      "left top right bottom",
      "",
    ]);
    expect(sidesOf(layer(0, 0, 400, 300, 10), layer(0, 0, 50, 50))[0]).toBe("");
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
