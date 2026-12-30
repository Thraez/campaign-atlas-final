// @vitest-environment jsdom
/** R-125: how close one can zoom in goes by the deepest layer under the spot; the sea is one too. */
import { describe, expect, it } from "vitest";
import { apply, scaleOf } from "@/atlas/canvas/matrix";
import { placeInView, sceneFor } from "@/atlas/canvas/scene";
import { deepestZoom, depthAt, mapDepth, NEAR_PX, seaDepth } from "@/atlas/canvas/zoomDepth";
import type { MapDocument, OceanPlacement, Point } from "@/atlas/content/schema";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { enterZoom, type TreeView } from "@/atlas/ocean/zoomHandoff";
import { deepTree, deepWorldMap } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const OCEAN: TreeView = { kind: "ocean" };
const inMap = (mapId: string): TreeView => ({ kind: "map", mapId });
const size = { x: 1440, y: 900 };

/** Lands on an ocean, 3000 units apart, each scaled as given. */
const lands = (scales: number[], over: Partial<MapDocument> = {}, more: MapDocument[] = []) =>
  buildMapTree({
    ...makeProject({
      maps: [...scales.map((_, i) => deepWorldMap(`l${i}`, 1000, 1000, over)), ...more],
    }),
    ocean: {
      width: 20000,
      height: 6000,
      sea: "default",
      onOcean: scales.map((scale, i): OceanPlacement => ({
        map: `l${i}`,
        x: i * 5000,
        y: 0,
        scale,
        rotation: 0,
      })),
    },
  });
const depth = (over: Partial<MapDocument>) => {
  const tree = lands([1], over);
  return mapDepth(tree, tree.byId.get("l0")!, size);
};
const layer = deepWorldMap("x", 1000, 1000).layers[0];

describe("a map's own depth", () => {
  it("is 4 screen px for each px of its sharpest picture", () => {
    expect(depth({})).toBe(2);
    expect(depth({ layers: [{ ...layer, pxWidth: 4000 }] })).toBe(4);
    expect(
      depth({
        layers: [
          { ...layer, pxWidth: 500 },
          { ...layer, width: 100 },
        ],
      }),
    ).toBe(2);
  });

  it("is its zoom.max where one was chosen; the old format's range was not", () => {
    expect(depth({ zoom: { min: -1, max: 3 } })).toBe(3);
    expect(depth({ zoom: { min: -1, max: 4 } })).toBe(4);
    expect(depth({ zoom: { min: -6, max: 4 } })).toBe(2);
  });

  it("stays 4 without a picture, and is never below the fit or where a zoom in lands", () => {
    expect(depth({ layers: [] })).toBe(4);
    // 1440 x 900 on a map of 1000 x 1000: both are at 900 px.
    expect(depth({ zoom: { min: -9, max: -5 } })).toBeCloseTo(Math.log2(0.9), 6);
  });
});

describe("the sea's depth", () => {
  it("is one number, the middle one of its lands'", () => {
    // In the ocean's zoom the lands end at 2, 1 and 0.
    const tree = lands([1, 2, 4]);
    expect(seaDepth(tree, size)).toBe(1);
    expect(depthAt(tree, OCEAN, [3000, 5000], size)).toBe(1);
    expect(depthAt(tree, OCEAN, [18000, 100], size)).toBe(1);
    // From a map one is in, over the same water: the same place to stop, in that map's zoom.
    expect(depthAt(tree, inMap("l2"), [2000, 1000], size)).toBe(1 + 2);
    expect(seaDepth(lands([1, 2]), size)).toBe(1.5);
    expect(seaDepth(lands([]), size)).toBe(4);
  });

  it("a coast and the water beside it end alike where the lands do", () => {
    const tree = lands([2, 2]);
    const [sea, coast] = [2100, 1990].map((x) => depthAt(tree, OCEAN, [x, 1000], size));
    expect(sea).toBeCloseTo(coast, 9);
  });
});

describe("at a spot", () => {
  const inOcean = (id: string) => Math.log2(scaleOf(placeInView(deepTree, OCEAN, id)!));
  const own = (id: string) => mapDepth(deepTree, deepTree.byId.get(id)!, size);
  const spot: Point = [400, 400];

  it("the deepest map there decides, the same from the ocean and from every map on the way", () => {
    const there = own("cellar") - inOcean("cellar");
    expect(there).toBeGreaterThan(4);
    for (const [view, off] of [
      [OCEAN, 0],
      [inMap("isle"), inOcean("isle")],
      [inMap("town"), inOcean("town")],
      [inMap("cellar"), inOcean("cellar")],
    ] as const) {
      const p = apply(placeInView(deepTree, view, "cellar")!, spot);
      expect(depthAt(deepTree, view, p, size), JSON.stringify(view)).toBeCloseTo(there + off, 6);
    }
  });

  it("beside a small town one gets on until its edge is 40 px away, and always to the same stop", () => {
    const thorp = deepWorldMap("thorp", 400, 300, {
      parent: "l0",
      frame: { x: 500, y: 500, width: 20, height: 15, rotation: 0 },
    });
    const tree = lands([1], {}, [thorp]);
    const at = (x: number) => depthAt(tree, inMap("l0"), [x, 507], size);
    expect(at(700)).toBe(2);
    // 1 px beside it: closer than the land goes, up to 40 px from it.
    expect(at(521)).toBeCloseTo(Math.log2(NEAR_PX), 9);
    expect(at(524)).toBeCloseTo(Math.log2(NEAR_PX / 4), 9);
    // On it: in, and as far as it goes.
    const enter = enterZoom(tree, tree.byId.get("thorp")!, { width: 1440, height: 900 })!;
    expect(enter).toBeGreaterThan(4);
    expect(at(510)).toBeGreaterThan(enter);
    expect(at(510)).toBeCloseTo(own2(tree) + Math.log2(20), 9);
  });
  const own2 = (tree: typeof deepTree) => mapDepth(tree, tree.byId.get("thorp")!, size);

  it("beside a small town on a large land it ends while the land's picture is whole", () => {
    for (const [side, town] of [
      [5000, 90],
      [8192, 40],
    ]) {
      const hamlet = deepWorldMap("hamlet", 400, 400, {
        parent: "l0",
        frame: { x: 500, y: 500, width: town, height: town, rotation: 0 },
      });
      const tree = lands([1], { width: side, height: side }, [hamlet]);
      const center: Point = [500 + town + 0.2, 520];
      const zoom = depthAt(tree, inMap("l0"), center, size);
      expect(zoom).toBeGreaterThan(4);
      const scene = sceneFor(tree, inMap("l0"), { center, zoom, turn: 0 }, { width: 1440, height: 900 }); // prettier-ignore
      expect(scene.maps.find((m) => m.node.map.id === "l0")!.picture).toBeCloseTo(1, 6);
    }
  });

  it("the view can be shown as close as the deepest map round it, for a drag away from it", () => {
    const most = own("cellar") - inOcean("cellar");
    expect(deepestZoom(deepTree, OCEAN, size)).toBeCloseTo(most, 9);
    expect(deepestZoom(deepTree, inMap("reef"), size)).toBeCloseTo(most + inOcean("reef"), 9);
  });
});
