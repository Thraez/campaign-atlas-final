// @vitest-environment node
/** R-123: how far the canvas pans back when no map is within reach. */
import { describe, expect, it } from "vitest";
import { KEEP_PX, mapsToReach, panBack, seaBack, seaCeiling } from "@/atlas/canvas/panBack";
import { placeInView, type SceneCamera } from "@/atlas/canvas/scene";
import { apply } from "@/atlas/canvas/matrix";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import type { Point } from "@/atlas/content/schema";
import { deepTree, deepWorldMap } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const VP = { width: 1000, height: 600 };
const OCEAN: TreeView = { kind: "ocean" };
const inMap = (mapId: string): TreeView => ({ kind: "map", mapId });
const camera = (center: Point, zoom: number, turn = 0): SceneCamera => ({ center, zoom, turn });
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const panned = (map: Point[], [x, y]: readonly [number, number]) =>
  map.map((p): Point => [p[0] - x, p[1] - y]);

describe("the way back", () => {
  it("is none while a map reaches far enough onto the screen, or without maps", () => {
    expect(panBack([box(-500, 100, KEEP_PX, 500)], VP)).toBeNull();
    expect(panBack([box(-5000, -5000, 5000, 5000)], VP)).toBeNull(); // the screen is inside it
    expect(panBack([box(300, 300, 310, 310)], VP)).toBeNull();
    expect(panBack([box(5000, 0, 6000, 600), box(0, 200, 100, 400)], VP)).toBeNull();
    expect(panBack([], VP)).toBeNull();
    expect(panBack([box(NaN, 0, 1, 1)], VP)).toBeNull();
  });

  it("is the shortest that puts 80 px of the nearest on screen", () => {
    expect(panBack([box(-500, 100, 0, 500)], VP)).toEqual([-80, 0]);
    expect(panBack([box(-900, 0, -400, 600), box(1100, 0, 1500, 600)], VP)).toEqual([180, 0]);
  });

  it("does not count land that shows in a corner only, where the minimap or a button lies", () => {
    const land = box(900, 500, 1600, 1100); // 100 px of it on screen, both ways
    const by = panBack([land], VP)!;
    const [x, y] = panned(land, by)[0];
    expect(Math.min(VP.width - x, VP.height - y)).toBeGreaterThanOrEqual(190);
    expect(panBack([box(900, 0, 1600, 600)], VP)).toBeNull(); // as far in, but along the edge
  });

  it("shows a turned map itself, not the empty corner round it", () => {
    const at = [1500, 1100];
    const diamond: Point[] = [[0, -400], [400, 0], [0, 400], [-400, 0]].map(([x, y]) => [at[0] + x, at[1] + y]); // prettier-ignore
    const by = panBack([diamond], VP)!;
    // The corner of what is kept of the screen is cut off along the diamond's upper left edge.
    const cut = VP.width - KEEP_PX + (VP.height - KEEP_PX) - 220;
    expect(at[0] - by[0] + (at[1] - by[1]) - 400).toBeCloseTo(cut, 6);
    expect(by[0]).toBeCloseTo(by[1], 6);
  });

  it("ends within reach from anywhere, on a screen of any size", () => {
    for (const vp of [VP, { width: 390, height: 844 }, { width: 120, height: 90 }])
      for (let i = 0; i < 200; i++) {
        const a = i * 2.4;
        const [r, far] = [40 + (i % 9) * 60, 300 + i * 20];
        const [x, y] = [Math.cos(i) * far, Math.sin(i) * far];
        const map = [0, 1, 2, 3].map((k): Point => [
          x + r * Math.cos(a + (k * Math.PI) / 2),
          y + r * Math.sin(a + (k * Math.PI) / 2),
        ]);
        const by = panBack([map], vp);
        if (!by) continue;
        expect(panBack([panned(map, by)], vp)).toBeNull();
        // Whole pixels do as well: Leaflet pans by those.
        expect(panBack([panned(map, [Math.round(by[0]), Math.round(by[1])])], vp)).toBeNull();
      }
  });
});

describe("the maps to come back to", () => {
  it("are the ones on the ocean, from any view", () => {
    expect(mapsToReach(deepTree, OCEAN, camera([9000, 5500], 0), VP)).toHaveLength(2);
    // From the reef, on the same ground.
    const there = mapsToReach(deepTree, inMap("reef"), camera([2000, 3500], 0), VP);
    mapsToReach(deepTree, OCEAN, camera([9000, 5500], 0), VP).forEach((m, i) =>
      m.forEach((p, j) => p.forEach((n, k) => expect(there[i][j][k]).toBeCloseTo(n, 6))),
    );
  });

  it("and a map inside one, where it reaches past its edge", () => {
    const tree = buildMapTree({
      ...makeProject({
        maps: [
          deepWorldMap("land", 1000, 1000),
          deepWorldMap("pier", 1000, 1000, {
            parent: "land",
            frame: { x: 900, y: 400, width: 200, height: 200, rotation: 0 },
          }),
        ],
      }),
      ocean: {
        width: 5000,
        height: 5000,
        sea: "default",
        onOcean: [{ map: "land", x: 0, y: 0, scale: 1, rotation: 0 }],
      },
    });
    // Out on the pier, with the land's edge far off screen.
    const at = camera(apply(placeInView(tree, OCEAN, "pier")!, [900, 500]), 4);
    const maps = mapsToReach(tree, OCEAN, at, VP);
    expect(panBack(maps.slice(0, 1), VP)).not.toBeNull();
    expect(panBack(maps, VP)).toBeNull();
  });

  it("without an ocean only the world one is in, with the copies beside it when it wraps", () => {
    const world = (wrapX: boolean) =>
      buildMapTree(
        makeProject({ maps: [deepWorldMap("a", 500, 500, { wrapX }), deepWorldMap("b", 9, 9)] }),
      );
    const spread = (wrapX: boolean) => {
      const maps = mapsToReach(world(wrapX), inMap("a"), camera([250, 250], 0), VP);
      return maps.map((m) => m[1][0] - m[0][0]);
    };
    expect(spread(false)).toEqual([500]);
    expect(spread(true)).toEqual([1500]);
  });
});

describe("the wide sea (R-125)", () => {
  const tree = buildMapTree({
    ...makeProject({
      maps: [
        deepWorldMap("land", 1000, 1000),
        deepWorldMap("far", 1000, 1000),
        deepWorldMap("town", 100, 100, {
          parent: "land",
          frame: { x: 400, y: 400, width: 50, height: 50, rotation: 0 },
        }),
      ],
    }),
    ocean: {
      width: 10000,
      height: 6000,
      sea: "default",
      onOcean: [
        { map: "land", x: 1000, y: 1000, scale: 1, rotation: 0 },
        { map: "far", x: 9500, y: 4000, scale: 1, rotation: 0 },
      ],
    },
  });
  const middle: [number, number] = [VP.width / 2, VP.height / 2];

  it("slides only once the middle has left the ocean, and back to its edge", () => {
    const by = (x: number, y: number, zoom = 0) => seaBack(tree, OCEAN, camera([x, y], zoom), VP);
    expect([by(5000, 3000, 4), by(0, 0), by(5000, 6000)]).toEqual([null, null, null]);
    expect(by(-300, 3000, 1)).toEqual([600, 0]);
    // A map that lies past the ocean's edge is a place to be as well.
    expect(by(10400, 4500)).toBeNull();
    expect(by(10600, 7000)).toEqual([-100, -1000]);
  });

  it("from a town deep inside it is the same edge", () => {
    // The town's px are half an ocean px; its corner lies at 1400, 1400.
    const [x, y] = seaBack(tree, inMap("town"), camera([-3000, 100], 0), VP)!;
    expect([x, y]).toEqual([expect.closeTo(200, 6), expect.closeTo(0, 6)]);
  });

  it("a zoom in over sea ends where a land would leave the screen; on land it is free", () => {
    const land = tree.byId.get("land")!.map;
    const soft = { ...land, layers: [{ blended: true }] } as unknown as typeof land;
    const blended = (x: number, y: number) => {
      const roots = tree.roots.map((n) => (n.map === land ? { ...n, map: soft } : n));
      const byId = new Map([...tree.byId, ...roots.map((n) => [n.map.id, n] as const)]);
      return seaCeiling({ ...tree, roots, byId }, OCEAN, camera([x, y], 0), VP, middle, 4);
    };
    const close = (x: number, y: number, at = middle) =>
      seaCeiling(tree, OCEAN, camera([x, y], 0), VP, at, 4);
    // 200 px from the land's edge, which may go to 80 px from the screen's.
    expect(close(2200, 1500)).toBeCloseTo(Math.log2((VP.width / 2 - KEEP_PX) / 200), 1);
    expect(close(1900, 1500)).toBe(4);
    // Blended into the sea, the edge of its picture is sea too: 150 px more to the land.
    expect(blended(2200, 1500)).toBeCloseTo(Math.log2((VP.width / 2 - KEEP_PX) / 350), 1);
    // Close to a coast, even at the edge of the screen.
    expect(close(2000 + VP.width / 2 - 5, 1500, [4, VP.height / 2])).toBe(4);
    // Nothing shows: no closer.
    expect(close(5000, 3000)).toBe(0);
  });
});
