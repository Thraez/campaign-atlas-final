// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { placeInView, type SceneCamera } from "@/atlas/canvas/scene";
import { apply, invert, multiply, scaleOf } from "@/atlas/canvas/matrix";
import { viewAfterPan } from "@/atlas/canvas/viewAfterPan";
import { depthAt } from "@/atlas/canvas/zoomDepth";
import type { AtlasProject, MapDocument, Point, SoundscapeConfig } from "@/atlas/content/schema";
import { buildMapTree, worldTurn, type MapTree } from "@/atlas/ocean/mapTree";
import { nextView, type TreeView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import { atlasSounds, canSoundAt, soundAt } from "@/atlas/sound/resolveSoundscape";
import { deepTree } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

const VP = { width: 1000, height: 700 };
const OCEAN: TreeView = { kind: "ocean" };
const at = (mapId: string): TreeView => ({ kind: "map", mapId });
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const one = (src: string, points: Point[], over: Partial<SoundscapeConfig> = {}) => ({
  areas: [{ id: "area-0", points, bed: { src, gain: 0.5 } }],
  ...over,
});

/** The deep world with these sounds on its maps. Every id is `area-0`, as in a player build. */
function world(
  sounds: Record<string, SoundscapeConfig>,
  hum = false,
  change: (m: MapDocument) => MapDocument = (m) => m,
): MapTree {
  const maps = [...deepTree.byId.values()].map(({ map }) =>
    change({ ...map, soundscape: sounds[map.id] }),
  );
  const ocean: AtlasProject["ocean"] = {
    ...deepTree.ocean!,
    onOcean: deepTree.roots.map((r) => r.placement!),
    ...(hum && { sound: { bed: { src: "hum.ogg", gain: 0.5 } } }),
  };
  return buildMapTree({ ...makeProject({ maps }), ocean });
}

const ISLE = one("isle.ogg", box(0, 0, 4000, 3000));
const TOWN = one("town.ogg", box(0, 0, 3000, 2001), { masterGain: 1 });
const INN = one("inn.ogg", box(0, 0, 900, 1400));
const ALL = { isle: ISLE, town: TOWN, inn: INN };

const turnOf = (tree: MapTree, view: TreeView) =>
  view.kind === "map" ? worldTurn(tree, tree.byId.get(view.mapId)!) : 0;

/** What plays with a spot of one map in the middle, that map `share` of the screen's width wide. */
function hear(
  tree: MapTree,
  view: TreeView,
  id: string,
  spot: Point,
  share: number,
  prev?: string,
) {
  const place = placeInView(tree, view, id)!;
  const width = tree.byId.get(id)!.map.width * scaleOf(place);
  const camera: SceneCamera = {
    center: apply(place, spot),
    zoom: Math.log2((VP.width * share) / width),
    turn: turnOf(tree, view),
  };
  return soundAt(atlasSounds(tree), tree, view, camera, VP, prev ?? null);
}
const SEA = { center: [9000, 5000] as Point, zoom: -2, turn: 0 };

describe("soundAt", () => {
  it("isle, town, inn on the way in, whichever of them is the current map", () => {
    const tree = world(ALL);
    for (const view of [OCEAN, at("isle"), at("town"), at("inn"), at("reef")]) {
      expect(hear(tree, view, "isle", [3500, 2500], 1.5)?.bed.src).toBe("isle.ogg");
      expect(hear(tree, view, "town", [300, 300], 1.5)?.bed.src).toBe("town.ogg");
      expect(hear(tree, view, "inn", [450, 300], 1.5)?.bed.src).toBe("inn.ogg");
      // Too small on screen to count: what is round it plays.
      expect(hear(tree, view, "town", [300, 300], 0.4)?.bed.src).toBe("isle.ogg");
    }
  });

  it("takes the map's volume into the loudness, and the usual one without", () => {
    const tree = world(ALL, true);
    expect(hear(tree, OCEAN, "isle", [3500, 2500], 1.5)?.bed.gain).toBeCloseTo(0.3);
    expect(hear(tree, OCEAN, "town", [300, 300], 1.5)?.bed.gain).toBeCloseTo(0.5);
    expect(atlasSounds(tree).ocean).toEqual({ src: "hum.ogg", gain: 0.3 });
  });

  it("a town without music, or with its sounds turned off, keeps the isle's", () => {
    for (const town of [undefined, { ...TOWN, enabled: false }]) {
      const tree = world({ isle: ISLE, ...(town && { town }) }, true);
      expect(hear(tree, at("town"), "town", [300, 300], 2)?.bed.src).toBe("isle.ogg");
    }
  });

  it("a shape drawn too large in the inn is not heard in the street", () => {
    const tree = world({ town: TOWN, inn: one("inn.ogg", box(-1500, -1500, 2400, 2900)) });
    expect(hear(tree, at("inn"), "inn", [450, 300], 1.5)?.bed.src).toBe("inn.ogg");
    for (const view of [at("inn"), at("town")]) {
      expect(hear(tree, view, "inn", [-200, 300], 1.5)?.bed.src).toBe("town.ogg");
    }
  });

  it("the ocean's sound plays at sea and on a map without any, and gives way to a map's", () => {
    const tree = world(ALL, true);
    expect(soundAt(atlasSounds(tree), tree, OCEAN, SEA, VP, null)?.key).toBe("ocean");
    expect(hear(tree, at("reef"), "reef", [500, 500], 2)?.bed.src).toBe("hum.ogg");
    expect(hear(tree, at("isle"), "isle", [3500, 2500], 1.5, "ocean")?.bed.src).toBe("isle.ogg");
  });

  it("without a sound there it is silent, whatever played before", () => {
    const tree = world(ALL);
    expect(soundAt(atlasSounds(tree), tree, OCEAN, SEA, VP, "isle/0")).toBeNull();
    expect(hear(world({}), OCEAN, "isle", [3500, 2500], 1.5)).toBeNull();
  });

  it("the last one holds on until 0.85 of the half, and a canvas without a size keeps it", () => {
    const tree = world({ reef: one("reef.ogg", box(0, 0, 1000, 1000)) }, true);
    // A square of this share of the width covers share² × 1000 / 700 of the screen.
    const wide = (cover: number) => Math.sqrt((cover * VP.height) / VP.width);
    const mid: Point = [500, 500];
    expect(hear(tree, OCEAN, "reef", mid, wide(0.51))?.bed.src).toBe("reef.ogg");
    expect(hear(tree, OCEAN, "reef", mid, wide(0.45))?.bed.src).toBe("hum.ogg");
    expect(hear(tree, OCEAN, "reef", mid, wide(0.45), "reef/0")?.bed.src).toBe("reef.ogg");
    expect(hear(tree, OCEAN, "reef", mid, wide(0.42), "reef/0")?.bed.src).toBe("hum.ogg");
    const none = { width: 0, height: 0 };
    expect(soundAt(atlasSounds(tree), tree, OCEAN, SEA, none, "reef/0")?.key).toBe("reef/0");
    expect(soundAt(atlasSounds(tree), tree, OCEAN, SEA, none, null)).toBeNull();
  });

  it("at the closest zoom a place of any size counts", () => {
    const tree = world({ reef: one("reef.ogg", box(499, 499, 501, 501)) });
    const view = at("reef");
    const size = { x: VP.width, y: VP.height };
    const zoom = depthAt(tree, view, [500, 500], size);
    const play = (z: number) =>
      soundAt(atlasSounds(tree), tree, view, { center: [500, 500], zoom: z, turn: 0 }, VP, null);
    expect(play(zoom)?.bed.src).toBe("reef.ogg");
    expect(play(zoom - 0.5)).toBeNull();
  });

  it("follows a region's shape", () => {
    const tree = world(
      { reef: { areas: [{ id: "area-0", regionId: "lagoon", bed: { src: "reef.ogg" } }] } },
      false,
      (m) =>
        m.id === "reef"
          ? { ...m, regions: [{ id: "lagoon", name: "", points: box(0, 0, 900, 900) } as never] }
          : m,
    );
    expect(hear(tree, OCEAN, "reef", [450, 450], 2)?.bed.src).toBe("reef.ogg");
  });

  it("leaves out a sound without a shape: its region is gone, or it has too few points", () => {
    const bed = { src: "x.ogg" };
    const three = box(0, 0, 9, 9).slice(1);
    const areas = [
      { id: "a", regionId: "gone", bed },
      { id: "b", points: three.slice(1), bed },
      { id: "c", points: three, bed },
    ];
    expect(atlasSounds(world({ reef: { areas } })).places.map((p) => p.key)).toEqual(["reef/2"]);
  });

  it("without an ocean another top-level map is another world", () => {
    const [isle, reef] = ["isle", "reef"].map((id) => deepTree.byId.get(id)!.map);
    const maps = [{ ...isle, soundscape: ISLE }, reef];
    const tree = buildMapTree(makeProject({ maps }));
    expect(hear(tree, at("isle"), "isle", [500, 500], 5)?.bed.src).toBe("isle.ogg");
    expect(hear(tree, at("reef"), "reef", [500, 500], 5)).toBeNull();
  });

  it("invites where something can sound", () => {
    const tree = world({ isle: ISLE });
    const can = (t: MapTree, view: TreeView) => canSoundAt(atlasSounds(t), t, view);
    expect(["isle", "town", "cellar", "reef"].map((id) => can(tree, at(id)))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(can(tree, OCEAN)).toBe(false);
    expect(can(world({}, true), OCEAN)).toBe(true);
    expect(can(world({}, true), at("reef"))).toBe(true);
  });
});

describe("a handoff is not heard", () => {
  // Two alike in place and size, so only rounding could tell them apart.
  const twice = { areas: [...TOWN.areas, { ...TOWN.areas[0], bed: { src: "town2.ogg" } }] };
  const trees = {
    "all with music": world(ALL, true),
    "only the isle": world({ isle: ISLE }),
    "two alike": world({ isle: ISLE, town: twice }, true),
  };
  /** The same before and after, from nothing and from what played. */
  const same = (
    tree: MapTree,
    a: { view: TreeView; camera: ViewCamera },
    b: { view: TreeView; camera: ViewCamera },
  ) => {
    const play = ({ view, camera }: typeof a, prev: string | null) =>
      soundAt(atlasSounds(tree), tree, view, { ...camera, turn: turnOf(tree, view) }, VP, prev);
    const before = play(a, null);
    expect(play(b, null)).toEqual(before);
    expect(play(b, before?.key ?? null)).toEqual(before);
    return before?.bed.src;
  };

  for (const [name, tree] of Object.entries(trees)) {
    it(`${name}: zooming in and out through every map`, () => {
      for (const [deep, spot] of [
        ["cellar", [400, 400]],
        ["cellar", [30, 30]],
        ["port", [700, 500]],
      ] as [string, Point][]) {
        let view = OCEAN as TreeView;
        let camera: ViewCamera = { center: apply(placeInView(tree, OCEAN, deep)!, spot), zoom: -4 };
        const trail: string[] = [];
        for (let i = 0; i < 400; i++) {
          const dz = i < 200 ? 0.07 : -0.07;
          camera = { ...camera, zoom: camera.zoom + dz };
          const r = nextView(tree, view, camera, VP, { direction: dz > 0 ? "in" : "out" });
          if (r.kind === "stay") continue;
          same(tree, { view, camera }, r);
          ({ view, camera } = r);
          trail.push(view.kind === "map" ? view.mapId : "ocean");
        }
        expect(trail).toEqual(
          deep === "port"
            ? ["isle", "port", "isle", "ocean"]
            : ["isle", "town", "inn", "cellar", "inn", "town", "isle", "ocean"],
        );
      }
    });

    it(`${name}: a pan off one map onto another`, () => {
      const view = at("town");
      const place = invert(placeInView(tree, OCEAN, "town")!);
      const onPort = apply(multiply(place, placeInView(tree, OCEAN, "port")!), [700, 500]);
      const camera = { center: onPort, zoom: -1.4, turn: turnOf(tree, view) };
      const to = viewAfterPan(tree, view, camera, VP);
      expect(to?.view).not.toEqual(view);
      same(tree, { view, camera }, to!);
    });
  }
});
