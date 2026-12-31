// @vitest-environment jsdom
/** R-123: which map one is in after a pan. */
import { describe, expect, it } from "vitest";
import { apply, scaleOf } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import { viewAfterPan, viewAtDepth } from "@/atlas/canvas/viewAfterPan";
import type { Point } from "@/atlas/content/schema";
import { buildMapTree, worldTurn } from "@/atlas/ocean/mapTree";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { deepWorldMap as map } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const VP = { width: 1000, height: 600 };
const OCEAN: TreeView = { kind: "ocean" };
const on = (mapId: string): TreeView => ({ kind: "map", mapId });
const tree = buildMapTree({
  ...makeProject({
    maps: [
      map("land", 1000, 1000),
      map("reef", 1000, 1000),
      map("town", 1000, 1000, {
        parent: "land",
        frame: { x: 700, y: 400, width: 200, height: 200, rotation: 30 },
      }),
    ],
  }),
  ocean: {
    width: 20000,
    height: 20000,
    sea: "default",
    onOcean: [
      { map: "land", x: 0, y: 0, scale: 1, rotation: 0 },
      { map: "reef", x: 1100, y: 0, scale: 1, rotation: 20 },
    ],
  },
});

/** From `view`, with this spot of the ocean in the middle at this zoom of the ocean's. */
function after(view: TreeView, spot: Point, zoom: number, vp = VP) {
  const id = view.kind === "map" ? view.mapId : null;
  const place = id ? placeInView(tree, view, "land")! : null; // the land lies on the ocean as it is
  const camera = {
    center: place ? apply(place, spot) : spot,
    zoom: zoom - (place ? Math.log2(scaleOf(place)) : 0),
    turn: id ? worldTurn(tree, tree.byId.get(id)!) : 0,
  };
  const to = viewAfterPan(tree, view, camera, vp);
  if (!to) return null;
  // The same ground at the same size.
  const back = to.view.kind === "map" ? placeInView(tree, OCEAN, to.view.mapId)! : null;
  const center = back ? apply(back, to.camera.center) : to.camera.center;
  expect(Math.hypot(center[0] - spot[0], center[1] - spot[1])).toBeLessThan(1e-6);
  expect(to.camera.zoom + (back ? Math.log2(scaleOf(back)) : 0)).toBeCloseTo(zoom, 6);
  return to.view;
}

describe("after a pan", () => {
  it("the current map stays while it holds the middle, also where another map lies in it", () => {
    expect(after(on("land"), [500, 500], 0)).toBeNull();
    expect(after(on("land"), [800, 500], 3)).toBeNull();
  });

  it("the map beside it takes over once the middle is well on it, and not back at once", () => {
    expect(after(on("land"), [1600, 500], 0)).toEqual(on("reef"));
    expect(after(on("reef"), [500, 500], 0)).toEqual(on("land"));
    // Right past either edge neither goes to the other: no way to flip to and fro.
    expect(after(on("land"), [1050, 200], 0)).toBeNull();
  });

  it("out of a town one is on the land round it", () => {
    expect(after(on("town"), [300, 300], 1.5)).toEqual(on("land"));
  });

  it("at open sea the current map stays while it shows, then the one it lies in, then the ocean", () => {
    expect(after(on("land"), [-200, 500], 0)).toBeNull();
    expect(after(on("land"), [-900, 500], 0)).toEqual(OCEAN);
    expect(after(on("town"), [-200, 500], 0.5)).toEqual(on("land"));
    expect(after(on("town"), [-900, 500], 0.5)).toEqual(OCEAN);
  });

  it("from the ocean one is on the land one has come to, if near enough", () => {
    expect(after(OCEAN, [500, 300], 0)).toEqual(on("land"));
    expect(after(OCEAN, [500, 300], -2)).toBeNull();
    expect(after(OCEAN, [-900, 300], 0)).toBeNull();
  });

  it("stays where the other view can't show the ground this large", () => {
    // Zoom 6 of the town's own is far past the closest the land allows.
    expect(after(on("town"), [300, 300], 5)).toBeNull();
  });
});

describe("at the end of a zoom in on the ground beside a map", () => {
  const size = { x: VP.width, y: VP.height };
  const at = (view: TreeView, center: Point, zoom: number) =>
    viewAtDepth(tree, view, { center, zoom, turn: 0 }, size)?.view ?? null;

  it("the land in the middle of the screen is the one one is in", () => {
    expect(at(OCEAN, [20, 500], 2)).toEqual(on("land"));
    expect(at(OCEAN, [-30, 500], 2)).toBeNull();
  });

  it("so is the town in a land, but the land stays while the middle is just off it", () => {
    expect(at(on("land"), [800, 600], 3)).toEqual(on("town"));
    expect(at(on("land"), [800, 700], 3)).toBeNull();
    expect(at(on("land"), [1005, 300], 3)).toBeNull();
  });
});
