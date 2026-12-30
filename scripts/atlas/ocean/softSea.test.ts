/**
 * R-122, engine 2: the land stays, the water is made anew. Small invented maps
 * made of numbers. What matters most is here first: what is under fog, and a
 * picture that shows nothing, change nothing at all.
 */
import { describe, expect, it } from "vitest";
import { paintedMap, type PaintedOptions } from "../../../src/test/helpers/paintedMap";
import { exactDistance, FAR } from "./distance";
import { GRAIN_SIDE, grainPicture, grainTile } from "./grain";
import type { Pixels } from "./grid";
import { paintShore } from "./paintShore";
import type { PlacedShore } from "./placed";
import { blendRecipe, type Rgb } from "./recipe";
import { planShore, type Shore } from "./shore";
import { softSea } from "./softSea";
import { DEEP_AT, makeWater, waterAt } from "./water";

const W = 500;
const H = 380;
const RECIPE = blendRecipe({ engine: 2 });
const copy = (p: Pixels): Pixels => ({ ...p, data: Uint8Array.from(p.data) });
const at = (p: Pixels, x: number, y: number) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]; // prettier-ignore
const place = (shore: Shore, x = 0, y = 0, w = W, h = H): PlacedShore => ({
  shore,
  corners: [[x, y], [x + w, y], [x, y + h]], // prettier-ignore
});

/** Large arrays by their bytes: `toEqual` looks at each number for seconds. */
const bytes = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const same = (a: ArrayBufferView, b: ArrayBufferView) =>
  expect(bytes(a).equals(bytes(b))).toBe(true);
const sameSea = (a: ReturnType<typeof softSea>, b: ReturnType<typeof softSea>) => {
  expect({ ...a!, data: 0 }).toEqual({ ...b!, data: 0 });
  same(a!.data, b!.data);
};

/** A picture through the whole engine, alone on its map. */
function made(picture: Pixels, recipe = RECIPE) {
  const plan = planShore(picture, recipe, 5);
  const water = makeWater([plan.shore.painted]);
  const grain = grainTile(plan.shore.patch, 1);
  const shown = copy(picture);
  const own = place(plan.shore);
  paintShore(shown, plan, { water, grain, grainStep: 1, own, beside: [] });
  const deep = water.deep.map(Math.round) as unknown as Rgb;
  return { plan, water, grain, shown, deep, sea: softSea([{ ...own, water }], deep) };
}

/** The picture as the build gives it: under the fog every number is 0. */
function fogged(opts: PaintedOptions, clear: (x: number, y: number) => boolean): Pixels {
  const p = paintedMap(W, H, opts);
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i += 4) if (!clear(x, y)) p.data.fill(0, i, i + 4);
  return p;
}

describe("nothing of what is hidden", () => {
  it("land under fog leaves no trace: every number is the same with and without it", () => {
    const clear = (x: number) => x < 260;
    const without = made(fogged({ islands: [[0.25, 0.5, 0.1]], cape: false }, clear));
    const hidden = made(fogged({ islands: [[0.25, 0.5, 0.1], [0.75, 0.5, 0.15]], cape: true }, clear)); // prettier-ignore
    same(hidden.shown.data, without.shown.data);
    sameSea(hidden.sea, without.sea);
    same(hidden.grain, without.grain);
    same(hidden.plan.shore.far!.data, without.plan.shore.far!.data);
    expect({ ...hidden.plan.shore, far: 0 }).toEqual({ ...without.plan.shore, far: 0 });
  });

  it("a colour left under the fog says nothing either", () => {
    const clear = (x: number) => x < 260;
    const a = fogged({}, clear);
    const b = copy(a);
    for (let i = 0; i < b.data.length; i += 4) if (b.data[i + 3] === 0) b.data.set([250, 9, 77], i);
    const [one, two] = [made(a), made(b)];
    same(two.shown.data, one.shown.data);
    sameSea(two.sea, one.sea);
  });

  it("the edge of fog is not a coast: land it cuts off has no pale water, and no picture of the sea", () => {
    // A look into the middle of a large island.
    const inside = (x: number, y: number) => Math.abs(x - 250) < 40 && Math.abs(y - 190) < 40;
    const d = made(fogged({ islands: [[0.5, 0.5, 0.3]], cape: false }, inside));
    expect(d.plan.shore.far).toBeNull();
    expect(d.sea).toBeNull();
    // It shows as it is, and nothing round it.
    const was = fogged({ islands: [[0.5, 0.5, 0.3]], cape: false }, inside);
    same(d.shown.data, was.data);
  });

  it("where a coast runs into the fog, the pale water keeps to the coast", () => {
    // The island's left half is seen: its cut side, up and down through the middle, is no coast.
    const d = made(fogged({ islands: [[0.5, 0.5, 0.2]], cape: false, letters: false }, (x) => x < 250)); // prettier-ignore
    const lift = (x: number, y: number) => {
      const s = d.sea!;
      const p = at(s, Math.floor(((x - s.x) / s.w) * s.width), Math.floor(((y - s.y) / s.h) * s.height)); // prettier-ignore
      return p[1] - d.deep[1];
    };
    const coast = lift(140, 190);
    expect(coast).toBeGreaterThan(10);
    // Ten pixels into the fog beside the island's middle, a hundred from any coast that is seen.
    expect(lift(262, 190)).toBeLessThan(coast / 2);
    expect(lift(262, 190)).toBeCloseTo(lift(238, 190), -1);
  });

  it("a small look at land is land, however small, and stays as it is", () => {
    const inside = (x: number, y: number) => x >= 240 && x < 246 && y >= 190 && y < 196;
    const was = fogged({}, inside);
    same(made(was).shown.data, was.data);
  });

  it("a picture that shows nothing gives nothing: no sea, no size", () => {
    const { shore } = planShore(
      fogged({}, () => false),
      RECIPE,
      5,
    );
    expect(shore).toMatchObject({ far: null, patch: null, box: { x0: 0, y0: 0, x1: 0, y1: 0 } });
    expect(shore.painted.all[3]).toBe(0);
    const seen = made(paintedMap(W, H));
    const beside = { ...place(shore, 4000, 4000), water: seen.water };
    const both = softSea([{ ...place(seen.plan.shore), water: seen.water }, beside], seen.deep);
    sameSea(both, seen.sea);
  });

  it("the grain shows no spot of the picture", () => {
    const { plan, grain } = made(paintedMap(1000, 760));
    const { side, data } = plan.shore.patch!;
    // Lay the piece it was made from on it, anywhere on a coarse grid: it never fits.
    let best = 0;
    const norm = (a: ArrayLike<number>) => Math.sqrt(Array.from(a).reduce((s, v) => s + v * v, 0));
    for (let oy = 0; oy < GRAIN_SIDE; oy += 64)
      for (let ox = 0; ox < GRAIN_SIDE; ox += 64) {
        const under = Float64Array.from(data, (_, i) => grain[((oy + Math.floor(i / side)) % GRAIN_SIDE) * GRAIN_SIDE + ((ox + (i % side)) % GRAIN_SIDE)]); // prettier-ignore
        const dot = data.reduce((s, v, i) => s + v * under[i], 0);
        best = Math.max(best, Math.abs(dot) / (norm(data) * norm(under)));
      }
    expect(best).toBeLessThan(0.2);
  });
});

describe("the water", () => {
  it("goes evenly from the shore to one deep, with no step on the way", () => {
    const { water, deep } = made(paintedMap(W, H));
    for (let c = 0; c < 3; c++) {
      let last = waterAt(water, c, 22, 1);
      for (let d = 23; d <= DEEP_AT; d++) {
        const now = waterAt(water, c, d, 1);
        expect(now).toBeLessThanOrEqual(last + 0.01);
        expect(last - now).toBeLessThan(2);
        last = now;
      }
      expect(Math.round(last)).toBe(deep[c]);
    }
    // Dark: the deep is no lighter than the painted open sea.
    expect(deep[0] + deep[1] + deep[2]).toBeLessThan(24 + 58 + 84);
  });

  it("the picture and the sea under it have the same colours, so its frame can't be seen", () => {
    const d = made(paintedMap(W, H, { islands: [[0.3, 0.5, 0.1]], cape: true, letters: false }));
    const { land, lines, signs } = d.plan;
    const sea = d.sea!;
    let compared = 0;
    for (let y = 0; y < H; y += 3)
      for (let x = 0; x < W; x += 3) {
        const i = y * W + x;
        const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
        const [r, g, b, a] = at(d.shown, x, y);
        // Nothing stands at the frame itself.
        if (edge === 0) expect(a).toBe(0);
        if (a < 60 || land[i] > 0 || lines[i] > 0 || signs[i] > 0) continue;
        const under = at(sea, Math.floor(((x + 0.5 - sea.x) / sea.w) * sea.width), Math.floor(((y + 0.5 - sea.y) / sea.h) * sea.height)); // prettier-ignore
        const ripple = d.grain[(y % GRAIN_SIDE) * GRAIN_SIDE + (x % GRAIN_SIDE)];
        const off = [r, g, b].map((v, k) => Math.abs(v - ripple - under[k]));
        if (Math.max(...off) > 4) expect.fail(`${x},${y}: ${[r, g, b, a]} on ${under}, ${ripple}`);
        compared++;
      }
    expect(compared).toBeGreaterThan(200);
  });

  it("the picture of the sea ends in exactly the canvas's own colour", () => {
    const { sea, deep } = made(paintedMap(W, H));
    const s = sea!;
    for (let x = 0; x < s.width; x++)
      for (const y of [0, s.height - 1]) expect(at(s, x, y)).toEqual([...deep, 255]);
    for (let y = 0; y < s.height; y++)
      for (const x of [0, s.width - 1]) expect(at(s, x, y)).toEqual([...deep, 255]);
  });

  it("a deep the DM chose changes the far water, and not what stands in the picture's reach", () => {
    const d = made(paintedMap(W, H));
    const own = { ...place(d.plan.shore), water: d.water };
    const other = softSea([own], [60, 10, 10])!;
    const px = (x: number, y: number) => Math.floor(((y - other.y) / other.h) * other.height) * other.width + Math.floor(((x - other.x) / other.w) * other.width); // prettier-ignore
    // By the island's coast, and at the end of the sea.
    const near = px(230 - 70 - 8, 197) * 4;
    expect([...other.data.slice(near, near + 3)]).toEqual([...d.sea!.data.slice(near, near + 3)]);
    expect(at(other, 0, 0)).toEqual([60, 10, 10, 255]);
  });

  it("two coasts add up softly, with no crease between them", () => {
    const { plan, water, deep } = made(paintedMap(W, H, { cape: false }));
    const one = { ...place(plan.shore), water };
    const s = softSea([one, { ...place(plan.shore, 420, 0), water }], deep)!;
    // From the first island to the second.
    const row = Math.floor(((197 - s.y) / s.h) * s.height);
    const col = (x: number) => Math.floor(((x - s.x) / s.w) * s.width);
    let last = at(s, col(305), row)[1];
    for (let c = col(305); c < col(575); c++) {
      const now = at(s, c, row)[1];
      expect(Math.abs(now - last)).toBeLessThanOrEqual(3);
      last = now;
    }
  });

  it("a picture below isn't flooded by the one over it", () => {
    const plan = planShore(paintedMap(W, H, { cape: false, letters: false }), RECIPE, 5);
    const water = makeWater([plan.shore.painted]);
    const grain = grainTile(null, 1);
    const draw = (near: PlacedShore[]) => {
      const beside = near.map((s) => ({ ...s, water }));
      const p = paintedMap(W, H, { cape: false, letters: false });
      paintShore(p, plan, { water, grain, grainStep: 1, own: place(plan.shore), beside });
      return at(p, 230 + 74, 197)[3];
    };
    expect(draw([])).toBeGreaterThan(200);
    // Its island lies over that spot.
    expect(draw([place(plan.shore, 74, 0)])).toBe(0);
  });
});

describe("the picture", () => {
  const map = paintedMap(1000, 760, { cape: true });
  const d = made(map);
  const { shown } = d;

  it("keeps its land as it is, and what is written in the sea; its frame and its own sea go", () => {
    expect(at(shown, 460, 395)).toEqual(at(map, 460, 395));
    expect(at(shown, 220, 638)).toEqual(at(map, 220, 638));
    expect(at(shown, 10, 400)).toEqual([0, 0, 0, 0]);
    expect(at(shown, 300, 120)).toEqual([0, 0, 0, 0]);
  });

  it("a stroke as thin as an I stays, a fleck of foam as large doesn't", () => {
    const sea = paintedMap(1000, 760, { cape: false, letters: false });
    // Five pixels each: too few to be seen as a sign by their number alone.
    const draw = (x: number, c: number[]) => {
      for (let y = 100; y < 105; y++) sea.data.set(c, (y * 1000 + x) * 4);
    };
    for (const x of [0, 2, 4, 6, 8]) {
      draw(200 + x, [240, 230, 208]);
      draw(300 + x, [74, 112, 136]);
    }
    const { shown } = made(sea);
    expect(at(shown, 204, 102)).toEqual([240, 230, 208, 255]);
    expect(at(shown, 304, 102)).toEqual([0, 0, 0, 0]);
  });

  it("land that was cut ends inside the picture, in a beach", () => {
    let x = 999;
    while (d.plan.land[500 * 1000 + x] < 0.5) x--;
    expect(x).toBeGreaterThan(880);
    expect(x).toBeLessThan(960);
    const [r, g, b] = at(shown, x - 2, 500);
    const land = at(map, 850, 500);
    expect(r + g + b).toBeLessThan(land[0] + land[1] + land[2] - 20);
  });

  it("a pixel that shows nothing keeps no colour, and the same picture gives the same bytes", () => {
    for (let i = 0; i < shown.data.length; i += 4) {
      if (shown.data[i + 3] === 0 && (shown.data[i] || shown.data[i + 1] || shown.data[i + 2])) {
        expect.fail(`colour at ${i / 4}`);
      }
    }
    expect(Buffer.from(made(map).shown.data).equals(Buffer.from(shown.data))).toBe(true);
  });

  it("a recipe at its ends still gives sound numbers", () => {
    for (const r of [
      { trim: 0, fade: 0, coast: 0, glow: 0 },
      { trim: 0.3, fade: 0.5, coast: 1, glow: 1 },
    ]) {
      const { plan, sea } = made(paintedMap(W, H), blendRecipe({ engine: 2, ...r }));
      expect(plan.land.every((v) => v >= 0 && v <= 1)).toBe(true);
      expect(plan.shore.far!.data.every(Number.isFinite)).toBe(true);
      expect(sea!.width).toBeGreaterThan(50);
    }
  });
});

describe("the parts", () => {
  it("distances are exact, on a slant too, and far away where nothing is marked", () => {
    const marks = new Uint8Array(40 * 30);
    marks[5 * 40 + 7] = 1;
    marks[25 * 40 + 33] = 1;
    const d = exactDistance(marks, 40, 30);
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) {
        const want = Math.min(Math.hypot(x - 7, y - 5), Math.hypot(x - 33, y - 25));
        expect(d[y * 40 + x]).toBeCloseTo(want, 3);
      }
    expect(exactDistance(new Uint8Array(12), 4, 3).every((v) => v === FAR)).toBe(true);
  });

  it("the grain goes round without a seam, and is thin", () => {
    const tile = grainTile(null, 1);
    const S = GRAIN_SIDE;
    const step = (of: (i: number) => number) => Array.from({ length: S }, (_, i) => Math.abs(of(i))).reduce((a, b) => a + b) / S; // prettier-ignore
    const seam = step((i) => tile[i * S] - tile[i * S + S - 1]);
    const inside = step((i) => tile[i * S + 200] - tile[i * S + 199]);
    expect(seam).toBeLessThan(inside * 1.5);
    const p = grainPicture(tile, [14, 32, 46]);
    const alpha = p.data.filter((_, i) => i % 4 === 3);
    expect(alpha.reduce((s, v) => s + v, 0) / alpha.length).toBeLessThan(40);
    expect(grainTile(null, 0).every((v) => v === 0)).toBe(true);
  });
});
