/** R-122: the four steps of engine 1 of the sea, on small invented maps drawn here. */
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { BlendV2 } from "../../../src/atlas/content/schemaV2";
import { drawnMap, PLATE } from "../../../src/test/helpers/drawnMap";
import { applyBlend, planBlend, type BlendPlan } from "./blendPicture";
import { coastGlow } from "./coastGlow";
import { coastLine, edgeAlpha } from "./edgeAlpha";
import { edgeNoise, type Pixels } from "./grid";
import { LAND, landMask, LEFT_OUT, SEA, UNSEEN } from "./landMask";
import { blendRecipe, hexRgb, seaRecipe } from "./recipe";
import { seaTint, TINT_SIDE, type PlacedSea } from "./seaTint";

const pixels = async (bytes: Buffer): Promise<Pixels> => {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
const copyOf = (p: Pixels): Pixels => ({ ...p, data: Uint8Array.from(p.data) });
const RECIPE: BlendV2 = { engine: 1, leaveOut: [PLATE] };
const SEED = 1234;

let map: Pixels;
let plan: BlendPlan;
let shown: Pixels;
const at = (x: number, y: number) => y * map.width + x;
const rgba = (p: Pixels, x: number, y: number) => [...p.data.slice(at(x, y) * 4, at(x, y) * 4 + 4)];
beforeAll(async () => {
  map = await pixels(await drawnMap());
  plan = planBlend(map, blendRecipe(RECIPE), SEED);
  shown = copyOf(map);
  applyBlend(shown, plan);
});

/** The first and last row of the cape that show, for each column from `x` on. */
const capeEnd = (p: Pixels) =>
  Array.from({ length: 100 }, (_, i) => {
    let x = p.width - 1;
    while (x > 0 && p.data[at(x, 450 + i) * 4 + 3] < 128) x--;
    return x;
  });

describe("landMask", () => {
  it("tells land, sea and what is left out", () => {
    const { kind, notSea } = landMask(map, blendRecipe(RECIPE));
    expect(kind[at(480, 420)]).toBe(LAND);
    expect(kind[at(850, 500)]).toBe(LAND);
    expect(kind[at(480, 650)]).toBe(SEA);
    expect(notSea[at(230, 602)], "a letter is no sea").toBe(1);
    for (const [x, y] of [[5, 300], [500, 20], [150, 100]]) expect(kind[at(x, y)]).toBe(LEFT_OUT); // prettier-ignore
  });

  it("knows nothing of a pixel that isn't seen whole, and lends its colour to none beside it", () => {
    const hide = (colour: number) => {
      const p = copyOf(map);
      for (let y = 300; y < 540; y++)
        for (let x = 300; x < 480; x++) p.data.set([colour, 0, 255 - colour, 0], at(x, y) * 4);
      return landMask(p, blendRecipe(RECIPE));
    };
    const [a, b] = [hide(0), hide(255)];
    expect(a.kind[at(400, 420)]).toBe(UNSEEN);
    expect(Buffer.from(a.kind).equals(Buffer.from(b.kind))).toBe(true);
    expect(Buffer.from(a.notSea).equals(Buffer.from(b.notSea))).toBe(true);
  });
});

describe("edgeAlpha and coastGlow", () => {
  it("the frame and the left-out plate are gone, and so are their colours", () => {
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++) {
        if (plan.alpha[at(x, y)] === 0) continue;
        const frame = Math.min(x, y, map.width - 1 - x, map.height - 1 - y) < 49;
        if (frame || (x < 299 && y < 149)) expect.fail(`${x},${y} shows`);
      }
    // Gold and parchment are red; no pixel that shows is, but for land and letters inside.
    for (let y = 0; y < 150; y++)
      for (let x = 0; x < 300; x++) {
        const [r, , b, a] = rgba(shown, x, y);
        if (a > 0 && r >= b) expect.fail(`${x},${y} has the plate's colour`);
      }
  });

  it("the sea inside stays as it is, with the names in it, and fades towards the edge", () => {
    for (const [x, y] of [[480, 620], [230, 602], [230, 590], [480, 420]]) expect(rgba(shown, x, y)).toEqual(rgba(map, x, y)); // prettier-ignore
    const row = [55, 70, 90, 140].map((x) => plan.alpha[at(x, 400)]);
    expect(row[0]).toBeLessThan(0.1);
    expect(row).toEqual([...row].sort((a, b) => a - b));
    expect(row[3]).toBe(1);
  });

  it("land that runs up to the frame ends in a coast, rough or straight as asked", () => {
    const rough = capeEnd(shown);
    expect(Math.max(...rough)).toBeLessThan(950);
    expect(Math.min(...rough)).toBeGreaterThan(890);
    expect(new Set(rough).size).toBeGreaterThan(5);

    const cut = copyOf(map);
    applyBlend(cut, planBlend(map, blendRecipe({ ...RECIPE, coast: 0, glow: 0 }), SEED));
    expect(new Set(capeEnd(cut)).size).toBe(1);
  });

  it("light lies in the water where land was cut, and none with a glow of 0", () => {
    const end = capeEnd(shown)[50];
    const [r, g, b, a] = rgba(shown, end + 8, 500);
    expect(a).toBeGreaterThan(20);
    expect([r, g, b]).toEqual([74, 122, 134]);
    const mask = landMask(map, blendRecipe(RECIPE));
    const noise = edgeNoise(map.width, map.height, mask.unit, SEED);
    expect(coastGlow(mask, blendRecipe({ engine: 1, glow: 0 }), noise).every((v) => v === 0)).toBe(
      true,
    );
  });

  it("each step gives numbers from 0 to 1, whatever the recipe", () => {
    for (const r of [
      { engine: 1 as const, trim: 0, fade: 0, coast: 0 },
      { engine: 1 as const, trim: 0.3, fade: 0.5, coast: 1, glow: 1 },
    ]) {
      const recipe = blendRecipe(r);
      const mask = landMask(map, recipe);
      const noise = edgeNoise(map.width, map.height, mask.unit, SEED);
      for (const a of [edgeAlpha(mask, recipe, noise), coastGlow(mask, recipe, noise)]) {
        expect(a.every((v) => v >= 0 && v <= 1)).toBe(true);
      }
      expect(coastLine(mask, recipe, noise).every(Number.isFinite)).toBe(true);
    }
  });
});

describe("applyBlend", () => {
  it("a pixel that shows nothing keeps no colour", () => {
    let clear = 0;
    for (let i = 0; i < shown.data.length; i += 4) {
      if (shown.data[i + 3] !== 0) continue;
      clear++;
      if (shown.data[i] | shown.data[i + 1] | shown.data[i + 2]) expect.fail(`colour at ${i / 4}`);
    }
    expect(clear).toBeGreaterThan(50_000);
  });

  it("nothing shows where the picture itself is clear, the light neither", () => {
    const p = copyOf(map);
    for (let y = 400; y < 600; y++)
      for (let x = 850; x < 1000; x++) p.data.set([0, 0, 0, 0], at(x, y) * 4);
    const own = planBlend(p, blendRecipe(RECIPE), SEED);
    applyBlend(p, own);
    for (let x = 850; x < 1000; x++) expect(rgba(p, x, 500)).toEqual([0, 0, 0, 0]);
  });

  it("a see-through picture shows as much as it did, frame and light left out", () => {
    const p = copyOf(map);
    for (let i = 3; i < p.data.length; i += 4) p.data[i] = 250;
    // A soft edge drawn by hand, on open sea: from whole to clear.
    for (let y = 545; y < 595; y++)
      for (let x = 480; x < 532; x++) p.data[at(x, y) * 4 + 3] = 255 - (x - 480) * 5;
    const was = copyOf(p);
    applyBlend(p, planBlend(p, blendRecipe(RECIPE), SEED));
    expect(rgba(p, 480, 420)).toEqual(rgba(was, 480, 420));
    for (let x = 480; x < 531; x++) expect(rgba(p, x, 570)).toEqual(rgba(was, x, 570));
    expect(rgba(p, 531, 570)).toEqual([0, 0, 0, 0]);
    expect(rgba(p, 5, 300)).toEqual([0, 0, 0, 0]);
  });

  it("no light lies in a pixel that is partly see-through", () => {
    const p = copyOf(map);
    // The outer end of the cape, where land is cut and light would lie.
    for (let y = 440; y < 560; y++) for (let x = 860; x < 1000; x++) p.data[at(x, y) * 4 + 3] = 254;
    const was = copyOf(p);
    applyBlend(p, planBlend(p, blendRecipe(RECIPE), SEED));
    for (let y = 440; y < 560; y++)
      for (let x = 860; x < 1000; x++) {
        const [r, g, b, a] = rgba(p, x, y);
        if (a > 0) expect([r, g, b]).toEqual(rgba(was, x, y).slice(0, 3));
      }
  });

  it("gives the same bytes each time, and another coast for another picture", () => {
    const again = (seed: number) => {
      const p = copyOf(map);
      applyBlend(p, planBlend(map, blendRecipe(RECIPE), seed));
      return Buffer.from(p.data);
    };
    expect(again(SEED).equals(Buffer.from(shown.data))).toBe(true);
    expect(again(SEED + 1).equals(Buffer.from(shown.data))).toBe(false);
  });

  it("a plan made small fits a picture of any size", async () => {
    const big = await pixels(await drawnMap({ width: 2400, height: 1800 }));
    applyBlend(big, plan);
    const px = (x: number, y: number) => [...big.data.slice((y * 2400 + x) * 4, (y * 2400 + x) * 4 + 4)]; // prettier-ignore
    expect(px(40, 900)).toEqual([0, 0, 0, 0]);
    expect(px(1152, 1008)).toEqual([...hexRgb("#8a7348")!, 255]);
  });

  it("refuses to work on a picture that wasn't shrunk", () => {
    const data = new Uint8Array(2000 * 4);
    expect(() =>
      planBlend({ data, width: 2000, height: 1 }, blendRecipe({ engine: 1 }), 1),
    ).toThrow(/shrink/);
  });
});

describe("seaTint", () => {
  const place = (sea: PlacedSea["sea"], x: number, y: number, w = 1000, h = 750): PlacedSea => ({
    sea,
    corners: [[x, y], [x + w, y], [x, y + h]], // prettier-ignore
  });

  it("takes the sea's colour and nothing of land, letters or frame", () => {
    const sea = hexRgb("#1c3f5c")!;
    let cells = 0;
    for (let i = 0; i < plan.sea.data.length; i += 4) {
      if (plan.sea.data[i + 3] === 0) continue;
      cells++;
      expect([...plan.sea.data.slice(i, i + 3)]).toEqual([...sea]);
    }
    expect(cells).toBeGreaterThan(500);
    const tint = seaTint([place(plan.sea, 0, 0)], seaRecipe({}))!;
    expect(tint.color).toEqual(sea);
    const { data } = tint.picture!;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && sea.some((v, c) => Math.abs(data[i + c] - v) > 1)) expect.fail();
    }
  });

  it("flows from one map's colour to the next, over the base, and is clear at its own edge", async () => {
    const green = planBlend(
      await pixels(await drawnMap({ sea: "#1c5c50" })),
      blendRecipe(RECIPE),
      SEED,
    ).sea;
    const both = [place(plan.sea, 0, 0), place(green, 1600, 0)];
    const tint = seaTint(both, seaRecipe({ color: "#000040" }))!;
    expect(tint.color).toEqual([0, 0, 64]);
    const p = tint.picture!;
    expect(Math.max(p.width, p.height)).toBe(TINT_SIDE);
    const on = (x: number, y: number) => {
      const col = Math.floor(((x - p.x) / p.w) * p.width);
      const i = (Math.floor(((y - p.y) / p.h) * p.height) * p.width + col) * 4;
      return [...p.data.slice(i, i + 4)];
    };
    const [left, mid, right] = [on(700, 200), on(1300, 375), on(2300, 200)];
    expect(left[2]).toBeGreaterThan(left[1]);
    expect(right[1]).toBeGreaterThan(right[2]);
    expect(mid[1]).toBeGreaterThan(left[1]);
    expect(mid[1]).toBeLessThan(right[1]);
    expect(left[3]).toBeGreaterThan(240);
    for (let col = 0; col < p.width; col++) expect(p.data[col * 4 + 3]).toBe(0);
    for (let row = 0; row < p.height; row++) expect(p.data[row * p.width * 4 + 3]).toBe(0);
  });

  it("a wider reach goes further", () => {
    const width = (reach: number) => seaTint([place(plan.sea, 0, 0)], seaRecipe({ reach }))!.picture!.w; // prettier-ignore
    expect(width(0)).toBe(1000);
    expect(width(1)).toBeGreaterThan(width(0.5));
  });

  it("without any sea there is no colour to take", () => {
    const none = { data: new Uint8Array(16), width: 2, height: 2 };
    expect(seaTint([], seaRecipe({ color: "#112233" }))).toBeNull();
    expect(seaTint([place(none, 0, 0)], seaRecipe({}))).toBeNull();
    // Nor does such a picture, all under fog perhaps, show in the others' sea.
    const alone = seaTint([place(plan.sea, 0, 0)], seaRecipe({}));
    expect(seaTint([place(plan.sea, 0, 0), place(none, 5000, 900, 90, 60)], seaRecipe({}))).toEqual(alone); // prettier-ignore
    expect(seaTint([place(none, 0, 0)], seaRecipe({ color: "#112233" }))).toEqual({
      color: [17, 34, 51],
      picture: null,
    });
  });
});
