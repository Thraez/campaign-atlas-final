/** R-123, part 5: the table window's camera, and what it takes as a message. */
import { describe, expect, it } from "vitest";
import { apply } from "@/atlas/canvas/matrix";
import { placeInView, viewToScreen } from "@/atlas/canvas/scene";
import type { Point } from "@/atlas/content/schema";
import { buildMapTree, worldTurn } from "@/atlas/ocean/mapTree";
import type { TreeView } from "@/atlas/ocean/zoomHandoff";
import { hostOrigin, readTableMessage, readTableView } from "@/atlas/table/messages";
import { sameGround, withinOcean, zoomForSpan } from "@/atlas/table/tableView";
import { deepTree as tree, deepWorldMap } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const SCREENS = [
  { width: 1920, height: 1080 },
  { width: 900, height: 1600 },
];
const at = (mapId: string): TreeView => ({ kind: "map", mapId });
const OCEAN: TreeView = { kind: "ocean" };
const turnOf = (v: TreeView) => (v.kind === "map" ? worldTurn(tree, tree.byId.get(v.mapId)!) : 0);

describe("the zoom that shows all the DM sees", () => {
  for (const screen of SCREENS)
    for (const span of [
      [1200, 700],
      [300, 900],
    ] as Point[])
      for (const turn of [0, 25, 90, -140])
        it(`${span} turned ${turn} on ${screen.width}x${screen.height}`, () => {
          const zoom = zoomForSpan(span, turn, screen);
          const to = viewToScreen({ center: [0, 0], zoom, turn }, screen);
          const seen = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([x, y]) => apply(to, [(x * span[0]) / 2, (y * span[1]) / 2]));
          const over = seen.map(([x, y]) => Math.max(-x, x - screen.width, -y, y - screen.height));
          // Inside, and one corner at the edge: no closer zoom would do.
          expect(Math.max(...over)).toBeCloseTo(0, 6);
        });
});

describe("the same ground in another view", () => {
  const screen = SCREENS[0];
  for (const [from, to] of [
    [OCEAN, at("town")],
    [at("town"), at("isle")],
    [at("town"), at("port")],
    [at("cellar"), at("reef")],
  ])
    it(`${JSON.stringify(from)} to ${JSON.stringify(to)}`, () => {
      const camera = { center: [400, 300] as Point, zoom: 1.5 };
      const there = sameGround(tree, from, camera, to)!;
      for (const id of ["isle", "cellar"]) {
        const spot = (view: TreeView, c: typeof camera) =>
          apply(
            viewToScreen({ ...c, turn: turnOf(view) }, screen),
            apply(placeInView(tree, view, id)!, [100, 50]),
          );
        const [a, b] = [spot(from, camera), spot(to, there)];
        const far = Math.max(1, Math.hypot(...a));
        // Matrices of a world 10000 px wide, on screen many times that.
        expect(Math.hypot(a[0] - b[0], a[1] - b[1]) / far).toBeLessThan(1e-3);
      }
    });

  it("has none for a map that isn't there, or lies in no common world", () => {
    const camera = { center: [0, 0] as Point, zoom: 0 };
    expect(sameGround(tree, OCEAN, camera, at("nowhere"))).toBeNull();
    const apart = buildMapTree(
      makeProject({ maps: [deepWorldMap("a", 10, 10), deepWorldMap("b", 10, 10)] }),
    );
    expect(sameGround(apart, at("a"), camera, at("b"))).toBeNull();
  });
});

it("never goes further out at sea than all the maps players have", () => {
  const screen = SCREENS[0];
  const far = withinOcean(tree, { center: [99999, 0], zoom: -20 }, screen);
  expect(withinOcean(tree, { center: [0, 0], zoom: -30 }, screen)).toEqual(far);
  expect(far.zoom).toBeGreaterThan(-20);
  expect(far.center[0]).toBeLessThan(99999);
  const close = { center: [1, 2] as Point, zoom: far.zoom + 1 };
  expect(withinOcean(tree, close, screen)).toEqual(close);
});

describe("messages", () => {
  const view = { map: "isle", center: [1, 2], span: [3, 4], place: null };
  it("takes a whole view and nothing else", () => {
    expect(readTableMessage({ n: 1, view: { ...view, why: "hidden" } })).toEqual({ n: 1, view });
    expect(readTableMessage({ n: 1, view: null })).toEqual({ n: 1, view: null });
    for (const bad of [null, "x", {}, { n: 0, view }, { n: 1 }, { n: 1, view: "isle" }]) {
      expect(readTableMessage(bad)).toBeNull();
    }
    for (const bad of [
      { ...view, map: "" },
      { ...view, center: [1, NaN] },
      { ...view, span: [0, 4] },
      { ...view, place: undefined },
    ])
      expect(readTableView(bad)).toBeNull();
  });
  it("knows its window by the port alone", () => {
    expect(hostOrigin("?host=4290")).toBe("http://127.0.0.1:4290");
    expect(hostOrigin("?host=evil.example")).toBeNull();
    expect(hostOrigin("")).toBeNull();
  });
});
