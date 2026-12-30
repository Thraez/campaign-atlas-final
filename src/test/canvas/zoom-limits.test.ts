// @vitest-environment jsdom
/** R-123: how far out the canvas goes, the same whichever map is the current one. */
import { expect, it } from "vitest";
import { scaleOf } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import { mapFloor, oceanFloor } from "@/atlas/canvas/zoomAnchor";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { deepTree as tree } from "../helpers/deepWorld";

const OCEAN: TreeView = { kind: "ocean" };
const size = { x: 1440, y: 900 };
/** One zoom level of `id` in the ocean's zoom: how much smaller its pixels lie there. */
const inOcean = (id: string) => Math.log2(scaleOf(placeInView(tree, OCEAN, id)!));

it("mapFloor: furthest out is the same size on screen from every map", () => {
  const floor = oceanFloor(tree, size)!;
  for (const id of ["isle", "town", "inn", "cellar"]) {
    expect(mapFloor(tree, tree.byId.get(id)!, size), id).toBeCloseTo(floor + inOcean(id), 6);
  }
});
