// @vitest-environment node
/**
 * The fog scan's own look at maps drawn over the fog of a map above (R-124): worked out apart from
 * the resolver, so the two check each other.
 */
import { describe, expect, it } from "vitest";
import type { FogOverlay, Point } from "../../src/atlas/content/schema";
import type { CampaignMapV2, MapV2 } from "../../src/atlas/content/schemaV2";
import { resolveCampaign } from "../../src/atlas/content/resolveCampaign";
import { childToParent } from "../../src/atlas/geometry/mapPlace";
import { mapsOverFog, overFog } from "./mapOverFog";

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const ALL = box(0, 0, 1000, 1000);
const SIZE = { width: 1000, height: 1000 };
const fogOf = (mapId: string, conceals: Point[][], reveals = [ALL]): FogOverlay => ({
  mapId,
  enabled: true,
  reveals,
  conceals,
});
const map = (id: string, extra: Partial<MapV2> = {}): MapV2 => ({
  id,
  name: id,
  ...SIZE,
  visibility: "player",
  layers: [{ id: "base", src: `${id}.png`, x: 0, y: 0, ...SIZE }],
  scale: { unitsPerPixel: 1, unitLabel: "mi" },
  zoom: { min: 0, max: 4 },
  ...extra,
});
const child = (
  id: string,
  parent: string,
  [x, y, side, rotation = 0]: number[],
  extra: Partial<MapV2> = {},
) => map(id, { parent, frame: { x, y, width: side, height: side, rotation }, ...extra });

describe("a shape over fog", () => {
  it("is any part of it no reveal lights, or a fog shape covers, on the map", () => {
    const lit = fogOf("m", [box(400, 400, 500, 500)]);
    expect(overFog(box(0, 0, 400, 400), lit, SIZE)).toBe(false); // it shares a corner
    expect(overFog(box(0, 0, 402, 402), lit, SIZE)).toBe(true);
    expect(overFog(box(300, 300, 600, 600), lit, SIZE)).toBe(true); // all round it
    expect(overFog(box(900, 900, 1500, 1500), lit, SIZE)).toBe(false); // off the map: no ground
    const strips = fogOf("m", [], [box(0, 0, 100, 1000), box(200, 0, 300, 1000)]);
    expect(overFog(box(10, 10, 290, 20), strips, SIZE)).toBe(true); // the gap between
    expect(overFog(box(0, 0, 1, 1), fogOf("m", [], []), SIZE)).toBe(true);
    expect(overFog(box(0, 0, NaN, 1), lit, SIZE)).toBe(true);
  });
});

describe("maps over the fog of a map above", () => {
  const fogs = new Map([["top", fogOf("top", [box(500, 0, 600, 1000)])]]);

  it("finds a frame past its parent's edge, and a picture past its map's", () => {
    const wide = [{ id: "base", src: "w.png", x: 0, y: 0, width: 4000, height: 1000 }];
    const maps = [
      map("top"),
      child("land", "top", [300, 100, 100]),
      child("in", "land", [500, 0, 500]),
      child("out", "land", [900, 0, 5000]),
      child("wide", "top", [200, 400, 100], { layers: wide }),
      child("wraps", "top", [350, 700, 100], { wrapX: true }),
    ];
    expect([...mapsOverFog(maps, fogs)]).toEqual(["out", "wide", "wraps"]);
    expect([...mapsOverFog(maps, new Map())]).toEqual([]);
  });

  it("asks of the copies beside a map only what is drawn there: its pictures", () => {
    // The map is 350..450 of top and wraps; its picture is the middle third.
    const at = (x: number) => [{ id: "base", src: "n.png", x, y: 0, width: 300, height: 1000 }];
    const narrow = (x: number) => [
      map("top"),
      child("narrow", "top", [350, 700, 100], { wrapX: true, layers: at(x) }),
    ];
    expect([...mapsOverFog(narrow(100), fogs)]).toEqual([]); // 460..490
    expect([...mapsOverFog(narrow(400), fogs)]).toEqual(["narrow"]); // 490..520
  });

  it("stops, and names the map, on fog too far out to work out", () => {
    const far = new Map([["top", fogOf("top", [box(0, 0, 1e15, 1e15)])]]);
    const maps = [map("top"), child("land", "top", [0, 0, 100])];
    expect(() => mapsOverFog(maps, far)).toThrow(/"land".*"top"/);
  });

  it("finds the copies beside a map that wraps", () => {
    const maps = (wrapX: boolean) => [map("top", { wrapX }), child("quay", "top", [950, 0, 100])];
    const west = new Map([["top", fogOf("top", [box(0, 0, 40, 1000)])]]);
    expect(mapsOverFog(maps(true), west).size).toBe(1);
    expect(mapsOverFog(maps(false), west).size).toBe(0);
  });

  it("says the same as the resolver over many chains of maps", () => {
    let seed = 124;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const some = (from: number, to: number) => Math.round(from + next() * (to - from));
    let hidden = 0;
    let shown = 0;
    for (let i = 0; i < 1200; i++) {
      const turned = i % 2 === 1;
      const at = (from = -200) => [
        some(from, 900),
        some(from, 900),
        some(100, 600),
        turned ? some(0, 359) : 0,
      ];
      const layers = [
        { id: "base", src: "l.png", x: some(-300, 0), y: 0, width: some(900, 1500), height: 1000 },
      ];
      const maps = [
        map("top", { wrapX: i % 5 === 0 }),
        // Wholly off its own parent counts as fogged: the scan's frame check has that.
        child("land", "top", at(0)),
        child("town", "land", at()),
        child("inn", "town", at(), next() < 0.5 ? { layers } : {}),
      ];
      // The fog lies near the town, or there would be little to find.
      const [, land, town] = maps;
      const near = childToParent(town.frame!, town, [some(-500, 1500), some(-500, 1500)]);
      const [x, y] = childToParent(land.frame!, land, near);
      const [w, h] = [some(5, 100), some(5, 100)];
      const conceals = [box(x, y, x + w, y + h)];
      const open: CampaignMapV2 = { state: "open" };
      const top: CampaignMapV2 = { state: "fogged", reveals: [ALL], conceals };
      const campaign = {
        id: "a",
        name: "A",
        notes: "vault" as const,
        maps: { top, land: open, town: open, inn: open },
      };
      const { maps: verdicts } = resolveCampaign(
        { worlds: [{ world: { id: "w", name: "W" }, maps }], campaigns: [campaign] },
        [],
        "a",
      );
      const found = mapsOverFog(maps, new Map([["top", fogOf("top", conceals)]]));
      for (const v of verdicts) {
        // The resolver stops at a hidden parent, and tries a turned frame about its corner too.
        if (v.reason === "parent-hidden" || (turned && !v.ships && !found.has(v.id))) continue;
        expect(found.has(v.id), `${i} ${v.id}: ${v.reason}`).toBe(!v.ships);
        if (v.id === "inn" || v.id === "town") {
          if (v.ships) shown++;
          else hidden++;
        }
      }
    }
    expect(hidden).toBeGreaterThan(40);
    expect(shown).toBeGreaterThan(200);
  });
});
