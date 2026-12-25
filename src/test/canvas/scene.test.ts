// @vitest-environment node
/**
 * R-123: the scene on an invented world four levels deep. `isle` lies turned on the ocean, `town`
 * turned in it, `inn` is a floor plan in the town and `cellar` lies in the inn.
 */
import { describe, expect, it } from "vitest";
import {
  HUGE_PX,
  MAX_MAPS,
  placeInView,
  sceneFor,
  type Scene,
  type SceneCamera,
  type SceneMap,
} from "@/atlas/canvas/scene";
import { apply } from "@/atlas/canvas/matrix";
import { buildMapTree, worldTurn, type MapTree } from "@/atlas/ocean/mapTree";
import { nextView, type TreeView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import type { MapDocument, Point } from "@/atlas/content/schema";
import { makeLayer, makeMap, makeProject } from "../helpers/makeProject";

const map = (id: string, width: number, height: number, over: Partial<MapDocument> = {}) =>
  makeMap({
    id,
    name: id,
    width,
    height,
    layers: [makeLayer({ id, src: `${id}.webp`, small: `${id}.small.webp`, width, height })],
    ...over,
  });
const maps = [
  map("isle", 4000, 3000),
  map("reef", 1000, 1000),
  map("town", 3000, 2001, {
    parent: "isle",
    frame: { x: 1500, y: 1100, width: 300, height: 200, rotation: 25 },
  }),
  map("port", 1500, 1000, {
    parent: "isle",
    frame: { x: 1900, y: 1100, width: 300, height: 200, rotation: 0 },
  }),
  map("inn", 900, 1400, {
    parent: "town",
    frame: { x: 1400, y: 900, width: 90, height: 140, rotation: -10 },
  }),
  map("cellar", 800, 800, {
    parent: "inn",
    frame: { x: 400, y: 600, width: 80, height: 80, rotation: 0 },
  }),
];
const tree = buildMapTree({
  ...makeProject({ maps }),
  ocean: {
    width: 10000,
    height: 6000,
    sea: "default",
    onOcean: [
      { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 15 },
      { map: "reef", x: 7000, y: 2000, scale: 1, rotation: 0 },
    ],
  },
});
const SCREENS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const OCEAN: TreeView = { kind: "ocean" };
const turnOf = (t: MapTree, view: TreeView) =>
  view.kind === "map" ? worldTurn(t, t.byId.get(view.mapId)!) : 0;
const scene = (view: TreeView, camera: ViewCamera, vp = SCREENS[0], options = {}) =>
  sceneFor(tree, view, { ...camera, turn: turnOf(tree, view) } as SceneCamera, vp, options);
const byId = (s: Scene, id: string): SceneMap | undefined => s.maps.find((m) => m.id === id);
const corners = (m: SceneMap): Point[] => {
  const { width: w, height: h } = m.node.map;
  return ([[0, 0], [w, 0], [w, h], [0, h]] as Point[]).map((p) => apply(m.screen, p)); // prettier-ignore
};
/** The ocean's pixel under the middle of the cellar. */
const CELLAR = apply(placeInView(tree, OCEAN, "cellar")!, [400, 400]);

/** Zooms about the cellar's middle, a little a time; calls `on` at every handoff. */
function travel(
  vp: (typeof SCREENS)[number],
  direction: "in" | "out",
  from: { view: TreeView; camera: ViewCamera },
  on: (before: Scene, after: Scene, to: TreeView) => void,
) {
  let { view, camera } = from;
  const views = [view];
  for (let i = 0; i < 400; i++) {
    camera = { ...camera, zoom: camera.zoom + (direction === "in" ? 0.05 : -0.05) };
    const r = nextView(tree, view, camera, vp, { direction, maxZoom: 4 });
    if (r.kind === "stay") continue;
    on(scene(view, camera, vp), scene(r.view, r.camera, vp), r.view);
    ({ view, camera } = r);
    views.push(view);
    if (view.kind === (direction === "in" ? "map" : "ocean") && views.length === 5) break;
  }
  return { view, camera, views };
}

function expectSame(before: Scene, after: Scene) {
  expect(after.maps.map((m) => m.id)).toEqual(before.maps.map((m) => m.id));
  after.maps.forEach((m, i) => {
    const b = before.maps[i];
    corners(m).forEach((p, j) => {
      const q = corners(b)[j];
      expect(Math.hypot(p[0] - q[0], p[1] - q[1]), `${m.id} corner ${j}`).toBeLessThan(0.01);
    });
    for (const k of ["picture", "outline", "name"] as const) expect(m[k]).toBeCloseTo(b[k], 6);
    expect([m.drawn, m.marked, m.small]).toEqual([b.drawn, b.marked, b.small]);
  });
}

describe("a handoff", () => {
  for (const vp of SCREENS) {
    it(`changes nothing on screen, down four levels and back, at ${vp.width}x${vp.height}`, () => {
      const start = { view: OCEAN, camera: { center: CELLAR, zoom: -3 } };
      const down = travel(vp, "in", start, (b, a, to) => {
        expectSame(b, a);
        const id = to.kind === "map" ? to.mapId : "";
        // The map one comes into is whole, and its mark and name have gone.
        expect(byId(a, id)).toMatchObject({ picture: 1, outline: 0, name: 0 });
      });
      expect(down.views.map((v) => (v.kind === "map" ? v.mapId : "ocean"))).toEqual(
        ["ocean", "isle", "town", "inn", "cellar"], // prettier-ignore
      );
      const up = travel(vp, "out", down, expectSame);
      expect(up.view).toEqual(OCEAN);
    });
  }
});

describe("what is in it", () => {
  const isle = (id: string) => ({ kind: "map", mapId: id }) as TreeView;

  it("a small map is its mark, then its picture grows in and the mark goes", () => {
    const at = (zoom: number) => byId(scene(isle("isle"), { center: [1650, 1200], zoom }), "town")!;
    expect(at(-1)).toMatchObject({ picture: 0, outline: 1, name: 1, drawn: false, marked: true });
    const seen = [-0.5, 0, 0.5, 1, 1.5].map((z) => at(z).picture);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.some((v) => v > 0 && v < 1)).toBe(true);
    expect(at(1.5)).toMatchObject({ picture: 1, outline: 0, drawn: true });
  });

  it("reduced motion: there or not, nothing between", () => {
    for (let zoom = -2; zoom < 3; zoom += 0.1) {
      const s = scene(isle("isle"), { center: [1650, 1200], zoom }, SCREENS[0], { reduceMotion: true }); // prettier-ignore
      for (const m of s.maps)
        for (const v of [m.picture, m.outline, m.name]) expect([0, 1]).toContain(v);
    }
  });

  it("a map lies over the one it is in, and a later one over an earlier", () => {
    const ids = scene(isle("town"), { center: [1445, 970], zoom: 1 }).maps.map((m) => m.id);
    expect(ids.slice(0, 3)).toEqual(["isle", "town", "inn"]);
    expect(ids.indexOf("town")).toBeLessThan(ids.indexOf("port") === -1 ? 99 : ids.indexOf("port"));
  });

  it("leaves out what is off screen, tiny or millions of pixels wide", () => {
    // In the west of the isle: neither the reef nor the port is near.
    const west = scene(isle("isle"), { center: [300, 300], zoom: 1 });
    expect(west.maps.map((m) => m.id)).toEqual(["isle"]);
    // In the cellar the town would be 600,000 px wide, the isle millions.
    const deep = scene(isle("cellar"), { center: [400, 400], zoom: 1 });
    expect(deep.maps.map((m) => m.id)).toEqual(["inn", "cellar"]);
    for (const m of deep.maps) expect(m.node.map.width * m.screen[0]).toBeLessThan(HUGE_PX);
    // Nothing of a town shows on the ocean, not even its mark.
    const ocean = scene(OCEAN, { center: [5000, 3000], zoom: -3.5 });
    expect(ocean.maps.map((m) => m.id)).toEqual(["isle", "reef"]);
  });

  it("the small copy will do until the map is larger than it on screen", () => {
    const at = (zoom: number, pixelRatio = 1) =>
      byId(scene(OCEAN, { center: [3000, 2500], zoom }, SCREENS[0], { pixelRatio }), "isle")!.small;
    expect([at(-2), at(-1), at(-1, 2)]).toEqual([true, true, false]);
    expect(at(0)).toBe(false);
  });

  it("holds a limited number of pictures, the largest on screen first", () => {
    const many = Array.from({ length: 60 }, (_, i) => map(`m${i}`, i === 7 ? 90 : 40, 40));
    const t = buildMapTree({
      ...makeProject({ maps: many }),
      ocean: {
        width: 1000,
        height: 1000,
        sea: "default",
        onOcean: many.map((m, i) => ({ map: m.id, x: (i % 10) * 100, y: Math.floor(i / 10) * 100, scale: 1, rotation: 0 })), // prettier-ignore
      },
    });
    const s = sceneFor(t, OCEAN, { center: [500, 300], zoom: 0, turn: 0 }, SCREENS[0]);
    expect(s.maps.filter((m) => m.drawn)).toHaveLength(MAX_MAPS);
    expect(s.maps.find((m) => m.id === "m7")!.drawn).toBe(true);
    expect(s.maps).toHaveLength(60); // the others keep their mark
  });

  it("a view that is not in the tree is an empty scene", () => {
    expect(scene(isle("nowhere"), { center: [0, 0], zoom: 0 }).maps).toEqual([]);
  });
});
