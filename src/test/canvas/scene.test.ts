// @vitest-environment node
/**
 * R-123: the scene on an invented world four levels deep (`deepWorld.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  MAX_MAPS,
  NAME_GONE,
  NAME_GROWS,
  placeInView,
  sceneFor,
  type Scene,
  type SceneCamera,
  type SceneMap,
} from "@/atlas/canvas/scene";
import { apply } from "@/atlas/canvas/matrix";
import { pinSeen } from "@/atlas/canvas/names";
import { buildMapTree, worldTurn, type MapTree } from "@/atlas/ocean/mapTree";
import { HUGE_PX, nextView, type TreeView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import type { MapDocument, Point } from "@/atlas/content/schema";
import { deepTree as tree, deepWorldMap as map } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const SCREENS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const OCEAN: TreeView = { kind: "ocean" };
const turnOf = (t: MapTree, view: TreeView) =>
  view.kind === "map" ? worldTurn(t, t.byId.get(view.mapId)!) : 0;
const scene = (view: TreeView, camera: ViewCamera, vp = SCREENS[0], options = {}, t = tree) =>
  sceneFor(t, view, { ...camera, turn: turnOf(t, view) } as SceneCamera, vp, options);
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
  t = tree,
  levels = 5,
) {
  let { view, camera } = from;
  const views = [view];
  for (let i = 0; i < 400; i++) {
    camera = { ...camera, zoom: camera.zoom + (direction === "in" ? 0.05 : -0.05) };
    const r = nextView(t, view, camera, vp, { direction });
    if (r.kind === "stay") continue;
    on(scene(view, camera, vp, {}, t), scene(r.view, r.camera, vp, {}, t), r.view);
    ({ view, camera } = r);
    views.push(view);
    if (view.kind === (direction === "in" ? "map" : "ocean") && views.length === levels) break;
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
    for (const k of [
      "picture",
      "outline",
      "name",
      "sign",
      "zoom",
      "leave",
      "covered",
      "detail",
    ] as const)
      expect(m[k], `${m.id} ${k}`).toBeCloseTo(b[k], 6);
    for (const rank of ["big", "medium", "small"] as const)
      expect(pinSeen(rank, m.zoom, m.leave, false)).toBeCloseTo(pinSeen(rank, b.zoom, b.leave, false), 6); // prettier-ignore
    expect([m.drawn, m.marked, m.small]).toEqual([b.drawn, b.marked, b.small]);
  });
  // The names go by the zoom of the ground alone.
  expect(after.groundZoom).toBeCloseTo(before.groundZoom, 6);
}

describe("a handoff", () => {
  for (const vp of SCREENS) {
    it(`changes nothing on screen, down four levels and back, at ${vp.width}x${vp.height}`, () => {
      const start = { view: OCEAN, camera: { center: CELLAR, zoom: -3 } };
      const down = travel(vp, "in", start, (b, a, to) => {
        expectSame(b, a);
        const id = to.kind === "map" ? to.mapId : "";
        // The map one comes into is whole, and its mark and name have gone.
        expect(byId(a, id)).toMatchObject({ picture: 1, outline: 0, name: 0, sign: 0, detail: 1 });
      });
      expect(down.views.map((v) => (v.kind === "map" ? v.mapId : "ocean"))).toEqual(
        ["ocean", "isle", "town", "inn", "cellar"], // prettier-ignore
      );
      const up = travel(vp, "out", down, expectSame);
      expect(up.view).toEqual(OCEAN);
    });
  }

  it("nor into a town of 20 px, which fills the screen by then (R-125)", () => {
    const frame = { x: 1000, y: 700, width: 30, height: 20, rotation: 10 };
    const t = buildMapTree({
      ...makeProject({
        maps: [map("land", 2400, 1500), map("village", 1500, 1000, { parent: "land", frame })],
      }),
      ocean: {
        width: 6000,
        height: 4000,
        sea: "default",
        onOcean: [{ map: "land", x: 1000, y: 1000, scale: 1, rotation: 0 }],
      },
    });
    const center = apply(placeInView(t, OCEAN, "village")!, [750, 500]);
    for (const vp of SCREENS) {
      const down = travel(vp, "in", { view: OCEAN, camera: { center, zoom: -3 } }, (b, a, to) => {
        expectSame(b, a);
        if (to.kind !== "map" || to.mapId !== "village") return;
        const [land, village] = [byId(a, "land")!, byId(a, "village")!];
        expect(20 * 2 ** land.zoom).toBeGreaterThanOrEqual(Math.min(vp.width, vp.height) - 1);
        expect([land.picture, village.picture]).toEqual([1, 1]);
      }, t, 3); // prettier-ignore
      expect(down.view).toEqual({ kind: "map", mapId: "village" });
      expect(travel(vp, "out", down, expectSame, t, 3).view).toEqual(OCEAN);
    }
  });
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

  it("the sign that one can go in stays while the whole ocean is on screen", () => {
    const whole = Math.log2(SCREENS[0].width / 10000);
    const s = scene(OCEAN, { center: [5000, 3000], zoom: whole });
    for (const id of ["isle", "reef"]) expect(byId(s, id)!.sign, id).toBe(1);
  });

  it("no map has its name over it while one is in it, also a wide one on a phone", () => {
    const wide = buildMapTree({
      ...makeProject({ maps: [map("flat", 4000, 1000), map("dot", 200, 200)] }),
      ocean: {
        width: 10000,
        height: 6000,
        sea: "default",
        onOcean: [
          { map: "flat", x: 1000, y: 1000, scale: 1, rotation: 0 },
          { map: "dot", x: 9000, y: 5000, scale: 1, rotation: 0 },
        ],
      },
    });
    for (const vp of SCREENS) {
      const at = (zoom: number) =>
        sceneFor(wide, isle("flat"), { center: [2000, 500], zoom, turn: 0 }, vp).maps[0];
      const { leave } = at(0);
      expect(at(leave - 0.7).name).toBe(1);
      for (let zoom = leave; zoom < leave + 4; zoom += 0.1) expect(at(zoom).name).toBe(0);
    }
  });

  it("a map that nearly fills the ocean has its name there, and none once one clicks into it", () => {
    const t = buildMapTree({
      ...makeProject({ maps: [map("land", 1000, 600)] }),
      ocean: {
        width: 1000,
        height: 600,
        sea: "default",
        onOcean: [{ map: "land", x: 0, y: 0, scale: 1, rotation: 0 }],
      },
    });
    const vp = SCREENS[0];
    const name = (zoom: number) =>
      sceneFor(t, OCEAN, { center: [500, 300], zoom, turn: 0 }, vp).maps[0].name;
    expect(name(Math.log2(Math.min(vp.width / 1160, vp.height / 696)))).toBeCloseTo(1);
    expect(name(Math.log2(Math.min(vp.width / 1000, vp.height / 600)))).toBeCloseTo(0);
  });

  it("the name of a map in another grows with it, and goes once its picture says enough", () => {
    for (const vp of SCREENS) {
      const share = (m: SceneMap) =>
        (Math.max(m.node.map.width, m.node.map.height) * 2 ** m.zoom) / Math.min(vp.width, vp.height); // prettier-ignore
      const seen = Array.from({ length: 80 }, (_, i) =>
        byId(scene(isle("isle"), { center: [1650, 1200], zoom: -4 + i * 0.1 }, vp), "town"),
      ).filter((m) => m !== undefined && m.outline + m.picture === 1);
      const grown = seen.map((m) => m!.grown);
      expect(grown).toEqual([...grown].sort((a, b) => a - b));
      expect(grown.some((g) => g > 0.2 && g < 0.8)).toBe(true);
      for (const m of seen as SceneMap[]) {
        if (share(m) <= NAME_GROWS[0]) expect(m.grown).toBe(0);
        if (share(m) >= NAME_GROWS[1]) expect(m.grown).toBe(1);
        // Gone, and still a map to press; never gone before there is some picture.
        if (share(m) >= NAME_GONE + 0.001) expect([m.name, m.marked]).toEqual([0, true]);
        if (m.picture === 0 && m.zoom > m.leave - 1.7) expect(m.name).toBeGreaterThan(0);
      }
      expect(seen.some((m) => share(m!) > NAME_GONE)).toBe(true);
    }
  });

  it("without a picture, or before it is there, the name stays until one is nearly in", () => {
    const at = (options = {}, t = tree) => {
      const cam = { center: [1650, 1200] as [number, number], zoom: 0 };
      const { leave, zoom } = byId(scene(isle("isle"), cam, SCREENS[0], {}, t), "town")!;
      const near = { ...cam, zoom: leave - zoom - 0.6 };
      return byId(scene(isle("isle"), near, SCREENS[0], options, t), "town")!.name;
    };
    expect(at()).toBe(0);
    expect(at({ loaded: (id: string) => +(id !== "town") })).toBe(1);
    const bare = structuredClone(tree);
    bare.byId.get("town")!.map.layers = [];
    expect(at({}, bare)).toBe(1);
  });

  it("a map on the ocean keeps its name's size", () => {
    for (const zoom of [-4, -2.5, -1])
      for (const m of scene(OCEAN, { center: [5000, 3000], zoom }).maps)
        if (m.node.parentId === null) expect(m.grown).toBe(1);
  });

  it("reduced motion: there or not, nothing between", () => {
    for (let zoom = -2; zoom < 3; zoom += 0.1) {
      const s = scene(isle("isle"), { center: [1650, 1200], zoom }, SCREENS[0], { reduceMotion: true }); // prettier-ignore
      for (const m of s.maps)
        for (const v of [m.picture, m.outline, m.name, m.sign]) expect([0, 1]).toContain(v);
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

  it("a smaller picture has a smaller copy, whatever its map is measured in", () => {
    const of = (layer: object, zoom: number, ahead = 0) => {
      const m = map("m", 1448, 1086);
      const t = buildMapTree(
        makeProject({ maps: [{ ...m, layers: [{ ...m.layers[0], small: "s.webp", ...layer }] }] }),
      );
      const view = { kind: "map", mapId: "m" } as const;
      const camera = { center: [724, 543] as [number, number], zoom: Math.log2(zoom), turn: 0 };
      return sceneFor(t, view, camera, SCREENS[0], { ahead }).maps[0].small;
    };
    // 1448 px wide, so the copy is 1024.
    expect([of({}, 1020 / 1448), of({}, 1028 / 1448)]).toEqual([true, false]);
    // The picture itself is 4000 px wide: 2048.
    const big = { pxWidth: 4000 };
    expect([of(big, 2040 / 1448), of(big, 2056 / 1448)]).toEqual([true, false]);
    // Zooming in, it asks sooner.
    expect([of({}, 700 / 1448, 0.5), of({}, 750 / 1448, 0.5)]).toEqual([true, false]);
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

  it("what lies on a map comes as one nears it, and goes as the map inside covers it", () => {
    const at = (id: string, zoom: number) =>
      byId(scene(isle("isle"), { center: [1650, 1200], zoom }), id)!;
    const { leave, zoom } = at("town", 0);
    const off = zoom; // the town's own zoom at the isle's zoom 0
    const near = [-1.1, -0.5, 0].map((d) => at("town", leave - off + d).detail);
    expect(near[0]).toBe(0);
    expect(near[1]).toBeGreaterThan(0);
    expect(near[1]).toBeLessThan(1);
    expect(near[2]).toBe(1);
    // The town grows over the isle: from none of the screen to all of it.
    expect(at("isle", -1)).toMatchObject({ covered: 0, detail: 1 });
    const zooms = Array.from({ length: 30 }, (_, i) => -1 + i * 0.2);
    const seen = zooms.map((z) => at("isle", z)).filter((m) => m !== undefined);
    const covered = seen.map((m) => m.covered);
    expect(covered).toEqual([...covered].sort((a, b) => a - b));
    expect(seen.at(-1)).toMatchObject({ covered: 1, detail: 0 });
  });

  it("ground under two maps that overlap is covered once", () => {
    const land = map("land", 1000, 1000);
    const inside = (id: string) =>
      map(id, 1000, 2000, { parent: "land", frame: { x: 0, y: 0, width: 500, height: 1000, rotation: 0 } }); // prettier-ignore
    const t = buildMapTree({
      ...makeProject({ maps: [land, inside("a"), inside("b")] }),
      ocean: {
        width: 1000,
        height: 1000,
        sea: "default",
        onOcean: [{ map: "land", x: 0, y: 0, scale: 1, rotation: 0 }],
      },
    });
    const s = sceneFor(t, isle("land"), { center: [500, 500], zoom: 0, turn: 0 }, { width: 1000, height: 1000 }); // prettier-ignore
    expect(byId(s, "a")!.picture).toBe(1);
    expect(byId(s, "land")!.covered).toBeCloseTo(0.5);
  });

  it("all that lies on a map one can't leave shows, from however far out", () => {
    const t = buildMapTree(makeProject({ maps: [map("land", 1000, 1000)] }));
    const s = sceneFor(t, isle("land"), { center: [500, 500], zoom: -5, turn: 0 }, SCREENS[0]);
    expect(byId(s, "land")).toMatchObject({ leave: -Infinity, detail: 1 });
  });

  it("a view that is not in the tree is an empty scene", () => {
    expect(scene(isle("nowhere"), { center: [0, 0], zoom: 0 }).maps).toEqual([]);
  });
});
