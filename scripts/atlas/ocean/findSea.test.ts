/**
 * R-122: engine 2 finds the sea in whatever colour it is painted, and the water keeps
 * that colour. Small invented maps; what is hidden comes first here too.
 */
import { describe, expect, it } from "vitest";
import { paintedMap, type PaintedOptions } from "../../../src/test/helpers/paintedMap";
import { chroma, okLab, okRgb } from "./colour";
import type { Pixels } from "./grid";
import { LAND, landMask, SEA } from "./landMask";
import { blendRecipe, type Rgb } from "./recipe";
import { planShore } from "./shore";
import { softSea } from "./softSea";
import { DEEP_AT, makeWater, outward, sharedDeep, waterAt, waterTo } from "./water";

const W = 500;
const H = 380;
const AUTO = blendRecipe({ engine: 2 });
const ISLAND = { islands: [[0.4, 0.5, 0.16]] as [number, number, number][], cape: false };
/** A spot well in the island, one by its pale shore, and one in the open sea. */
const ON_LAND = 190 * W + 200;
const BY_SHORE = 190 * W + 200 + 80 + 8;
const AT_SEA = 60 * W + 400;

const hueOf = (c: Rgb) => {
  const [, a, b] = okLab(...c);
  return (Math.atan2(b, a) * 180) / Math.PI;
};
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

const SEAS: [string, Rgb, Rgb][] = [
  ["bright blue", [40, 130, 210], [150, 200, 90]],
  ["pale cyan", [110, 205, 225], [225, 225, 215]],
  ["green, by a forest", [10, 90, 52], [92, 98, 40]],
  ["red, by a desert", [95, 12, 14], [205, 165, 95]],
  ["pale green, by dark woods", [186, 196, 176], [84, 104, 62]],
  ["grey, by snow", [96, 104, 108], [236, 238, 240]],
  ["dark teal", [18, 66, 78], [168, 122, 48]],
];

describe("finding the sea", () => {
  it.each(SEAS)("%s: the island is land, the sea and its pale shore are sea", (_, sea, land) => {
    const map = paintedMap(W, H, { ...ISLAND, sea: [...sea], land: [...land] });
    const { kind } = landMask(map, AUTO);
    expect([kind[ON_LAND], kind[BY_SHORE], kind[AT_SEA]]).toEqual([LAND, SEA, SEA]);
    // All of it: the island is a circle, and a little of its rim may go either way.
    const share = kind.filter((k) => k === LAND).length / (Math.PI * 80 * 80);
    expect(share).toBeGreaterThan(0.9);
    expect(share).toBeLessThan(1.15);
  });

  it("a picture of land only has no sea", () => {
    const land = paintedMap(W, H, { islands: [[0.5, 0.5, 2]], cape: false, letters: false });
    expect(landMask(land, AUTO).kind.includes(SEA)).toBe(false);
  });

  it("a sea the colour of sand isn't guessed, but a click on it finds it", () => {
    const map = paintedMap(W, H, { ...ISLAND, sea: [206, 186, 142], land: [104, 116, 62] });
    expect(landMask(map, AUTO).kind.includes(SEA)).toBe(false);
    const { kind } = landMask(map, blendRecipe({ sea: [[0.8, 0.16]] }));
    expect([kind[ON_LAND], kind[AT_SEA]]).toEqual([LAND, SEA]);
  });

  it("a tiny island is land, ink as large as it is not, and engine 1 leaves both out", () => {
    const map = paintedMap(1000, 760, { islands: [[0.4, 0.5, 0.16], [0.75, 0.3, 0.004]], cape: false, letters: false }); // prettier-ignore
    // Ink: a full dot, and strokes no lighter than the land.
    const draw = (x0: number, y0: number, w: number, h: number, c: number[]) => {
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) map.data.set(c, (y * 1000 + x) * 4);
    };
    draw(200, 600, 7, 7, [240, 230, 208]);
    draw(300, 600, 22, 2, [138, 115, 72]);
    const [islet, dot, stroke] = [228 * 1000 + 750, 603 * 1000 + 203, 601 * 1000 + 311];
    const spots = (a: Uint8Array) => [a[islet], a[dot], a[stroke]];
    const { kind, notSea } = landMask(map, AUTO);
    expect(spots(notSea)).toEqual([1, 1, 1]);
    expect(spots(kind)).toEqual([LAND, SEA, SEA]);
    expect(spots(landMask(map, blendRecipe({ engine: 1 })).kind)).toEqual([SEA, SEA, SEA]);
  });

  it("a purple patch on the land is land, though it is as dark and calm as the sea", () => {
    const map = paintedMap(W, H, { ...ISLAND, sea: [30, 50, 66], land: [168, 122, 48] });
    for (let y = 170; y < 210; y++)
      for (let x = 170; x < 230; x++) map.data.set([44, 44, 60], (y * W + x) * 4);
    const { kind } = landMask(map, AUTO);
    expect([kind[ON_LAND], kind[AT_SEA]]).toEqual([LAND, SEA]);
  });

  it("a number for land is what it was: so much bluer than red", () => {
    const map = paintedMap(W, H, ISLAND);
    expect(landMask(map, blendRecipe({ land: 9 })).kind[AT_SEA]).toBe(SEA);
    expect(landMask(map, blendRecipe({ land: 200 })).kind[AT_SEA]).toBe(LAND);
  });
});

describe("nothing of what is hidden", () => {
  const fogged = (opts: PaintedOptions, under?: number[]): Pixels => {
    const p = paintedMap(W, H, opts);
    for (let i = 0; i < W * H; i++) {
      if (i % W < 260) continue;
      p.data.set([...(under ?? [0, 0, 0]), 0], i * 4);
    }
    return p;
  };
  const all = (p: Pixels, recipe = AUTO) => {
    const { shore, land } = planShore(p, recipe, 5);
    const parts = [shore.far!.data, land, shore.painted.steps, shore.painted.all];
    return Buffer.concat(parts.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
  };
  const red = { sea: [95, 12, 14], land: [205, 165, 95], letters: false } as PaintedOptions;
  const seen: [number, number, number] = [0.25, 0.5, 0.1];

  it("land and colours under the fog change nothing in what is found", () => {
    const one = all(fogged({ ...red, islands: [seen], cape: false }));
    const more = fogged({ ...red, islands: [seen, [0.78, 0.5, 0.15]], cape: true });
    expect(all(more).equals(one)).toBe(true);
    // Another sea left in the numbers there.
    const blue = fogged({ ...red, islands: [seen], cape: false }, [20, 60, 200]);
    expect(all(blue).equals(one)).toBe(true);
  });

  it("a click under the fog is as if it weren't there", () => {
    const p = fogged({ ...red, islands: [seen], cape: false });
    expect(all(p, blendRecipe({ sea: [[0.8, 0.2]] })).equals(all(p))).toBe(true);
    const beside = blendRecipe({ sea: [[0.8, 0.2], [0.45, 0.1]] }); // prettier-ignore
    expect(all(p, beside).equals(all(p, blendRecipe({ sea: [[0.45, 0.1]] })))).toBe(true);
  });
});

const waterOf = (sea: Rgb, land: Rgb) => {
  const map = paintedMap(W, H, { ...ISLAND, sea: [...sea], land: [...land] });
  const { shore } = planShore(map, AUTO, 5);
  return { shore, water: makeWater([shore.painted]) };
};

describe("the colours of the water", () => {
  it("light, a and b go there and back", () => {
    for (const c of [
      [0, 0, 0],
      [255, 255, 255],
      [200, 30, 90],
      [12, 80, 60],
    ] as Rgb[])
      // prettier-ignore
      okRgb(okLab(...c)).forEach((v, k) => expect(v).toBeCloseTo(c[k], 2));
  });

  it.each(SEAS)("%s: the deep is that sea, a little darker, and no black", (_, sea, land) => {
    const { deep } = waterOf(sea, land).water;
    const [was, now] = [okLab(...sea), okLab(...deep)];
    expect(now[0]).toBeLessThan(was[0]);
    expect(now[0]).toBeGreaterThan(was[0] * 0.9);
    if (chroma(was) > 0.03) expect(apart(hueOf(deep), hueOf(sea))).toBeLessThan(10);
  });

  const RED = waterOf([95, 12, 14], [205, 165, 95]);
  const GREEN = waterOf([10, 90, 52], [150, 120, 60]);

  it.each([
    ["red to green", RED, GREEN.water.deep],
    ["green to red", GREEN, RED.water.deep],
  ])("%s: an even way, whole in its colour all along", (_, from, to) => {
    const at = waterTo(from.water, 1, to);
    const colour = (d: number) => [at(0, d), at(1, d), at(2, d)] as Rgb;
    // By the coast nothing of the other sea.
    for (let c = 0; c < 3; c++) expect(at(c, 20)).toBeCloseTo(waterAt(from.water, c, 20, 1), 5);
    const least = Math.min(chroma(okLab(...from.water.deep)), chroma(okLab(...to)));
    for (let d = 25; d < DEEP_AT; d++) {
      expect(chroma(okLab(...colour(d)))).toBeGreaterThan(least * 0.6);
      for (let c = 0; c < 3; c++) expect(Math.abs(at(c, d + 1) - at(c, d))).toBeLessThan(6);
    }
    // Half of the way lies in the nearer third, so no colour stays whole and then turns in a ring.
    expect(outward(DEEP_AT / 3)).toBeGreaterThan(0.45);
    colour(DEEP_AT).forEach((v, c) => expect(v).toBeCloseTo(to[c], 3));
  });

  it.each<[string, Rgb]>([
    ["neutral", [100, 100, 100]],
    ["warm", [104, 102, 97]],
  ])("a %s grey sea goes over into blue by no other colour", (_, grey) => {
    const from = { ...RED.water, deep: grey, scale: RED.water.scale.map((_v, i) => grey[i % 3]) };
    const to: Rgb = [30, 90, 170];
    const at = waterTo(from, 1, to);
    for (let d = 0; d <= DEEP_AT; d++) {
      const [r, g, b] = [at(0, d), at(1, d), at(2, d)];
      expect(r).toBeLessThan(g + 6);
      expect(g).toBeLessThan(b + 6);
    }
  });

  it("a grey sea alone stays itself", () => {
    const deep = sharedDeep([{ deep: [60, 64, 68], weight: 2 }]);
    [60, 64, 68].forEach((v, c) => expect(deep[c]).toBeCloseTo(v, 1));
  });

  it("seas far apart in colour, such as red and green, meet in blue, never in a grey mean", () => {
    const seas: Rgb[] = [[90, 10, 12], [8, 84, 50], [20, 90, 190]]; // prettier-ignore
    const deep = sharedDeep(seas.map((d) => ({ deep: d, weight: 1 })));
    expect(deep[2]).toBeGreaterThan(deep[1]);
    expect(deep[1]).toBeGreaterThan(deep[0]);
    // Two blues have one of the two.
    const blues: Rgb[] = [[10, 40, 90], [20, 70, 100]]; // prettier-ignore
    const blue = sharedDeep(blues.map((d) => ({ deep: d, weight: 1 })));
    expect(Math.min(...blues.map((s) => apart(hueOf(s), hueOf(blue))))).toBeLessThan(4);
    expect(chroma(okLab(...deep))).toBeGreaterThan(0.08);
    // Alone, or beside its own like, a sea is itself.
    sharedDeep([{ deep: seas[1], weight: 3 }]).forEach((v, c) => expect(v).toBeCloseTo(seas[1][c], 2)); // prettier-ignore
  });

  it("two seas on one ocean: each its own at its coast, and no line between them", () => {
    const place = (x: number) => [[x, 0], [x + W, 0], [x, H]] as never; // prettier-ignore
    const deep = sharedDeep([RED, GREEN].map((s) => ({ deep: s.water.deep, weight: 1 })));
    const s = softSea(
      [
        { ...RED, corners: place(0) },
        { ...GREEN, corners: place(620) },
      ],
      deep.map(Math.round) as unknown as Rgb,
    )!;
    const row = Math.floor(((190 - s.y) / s.h) * s.height);
    const px = (x: number) => {
      const i = (row * s.width + Math.floor(((x - s.x) / s.w) * s.width)) * 4;
      return [s.data[i], s.data[i + 1], s.data[i + 2]];
    };
    const [red, green] = [px(200 + 80 + 14), px(620 + 200 - 80 - 14)];
    expect(red[0]).toBeGreaterThan(red[1] + 40);
    expect(green[1]).toBeGreaterThan(green[0] + 40);
    // Two pixels are four steps here: no more than on the even way of one map.
    for (let x = 300; x < 720; x += 2)
      px(x).forEach((v, c) => expect(Math.abs(v - px(x + 2)[c])).toBeLessThanOrEqual(16));
  });
});
