// @vitest-environment jsdom
/** R-123: how far out and how close the canvas goes, the same whichever map is the current one. */
import { expect, it } from "vitest";
import { apply, scaleOf } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import { closestAt, mapFloor, oceanFloor, viewZoomLimits } from "@/atlas/canvas/zoomAnchor";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import type { Point } from "@/atlas/content/schema";
import { deepTree as tree } from "../helpers/deepWorld";

const OCEAN: TreeView = { kind: "ocean" };
const size = { x: 1440, y: 900 };
/** One zoom level of `id` in the ocean's zoom: how much smaller its pixels lie there. */
const inOcean = (id: string) => Math.log2(scaleOf(placeInView(tree, OCEAN, id)!));
const CELLAR: Point = apply(placeInView(tree, OCEAN, "cellar")!, [400, 400]);

it("mapFloor: furthest out is the same size on screen from every map", () => {
  const floor = oceanFloor(tree, size)!;
  for (const id of ["isle", "town", "inn", "cellar"]) {
    expect(mapFloor(tree, tree.byId.get(id)!, size), id).toBeCloseTo(floor + inOcean(id), 6);
  }
});

it("closestAt: over a map deep inside, as close as that map goes; beside it, as close as the view", () => {
  const deepest = viewZoomLimits(tree, { kind: "map", mapId: "cellar" }, size, 4)[1];
  const there = deepest - inOcean("cellar");
  expect(there).toBeGreaterThan(4);
  expect(closestAt(tree, OCEAN, CELLAR, size, 4)).toBeCloseTo(there, 6);
  // From a map on the way: the same closest, in its own zoom.
  const inTown = apply(placeInView(tree, { kind: "map", mapId: "town" }, "cellar")!, [400, 400]);
  expect(closestAt(tree, { kind: "map", mapId: "town" }, inTown, size, 4)).toBeCloseTo(
    there + inOcean("town"),
    6,
  );
  // Open sea.
  expect(closestAt(tree, OCEAN, [9000, 200], size, 4)).toBe(4);
});
