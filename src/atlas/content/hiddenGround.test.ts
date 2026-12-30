/**
 * A map that ships never lies on ground that a map above it hides from that campaign, however far
 * above (R-124). Each case runs in two campaigns: the ground is hidden in `a` and shown in `b`.
 */
import { describe, expect, it } from "vitest";
import { placeInView } from "@/atlas/canvas/scene";
import { apply } from "@/atlas/canvas/matrix";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import type { AtlasProject, Point } from "./schema";
import { resolveCampaign, type CampaignResolverModel, type WorldNote } from "./resolveCampaign";
import type { CampaignMapV2, FrameV2, LayerV2, MapV2, RegionV2, RouteV2, VisibilityValue } from "./schemaV2";

const SIZE = 1000;
const OPEN: CampaignMapV2 = { state: "open" };
const HIDDEN_IN_A: VisibilityValue = { a: "dm", b: "player" };

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const frame = (x: number, y: number, width: number, height = width, rotation = 0): FrameV2 => ({
  x,
  y,
  width,
  height,
  rotation,
});
const layer = (x: number, y: number, width: number, height: number): LayerV2 => ({
  id: "wide",
  src: "images/wide.png",
  x,
  y,
  width,
  height,
});
const map = (id: string, extra: Partial<MapV2> = {}): MapV2 => ({
  id,
  name: `Map ${id}`,
  width: SIZE,
  height: SIZE,
  visibility: "player",
  layers: [],
  scale: { unitsPerPixel: 1, unitLabel: "mi" },
  zoom: { min: 0, max: 4 },
  ...extra,
});
const child = (id: string, parent: string, at: FrameV2, extra: Partial<MapV2> = {}): MapV2 =>
  map(id, { parent, frame: at, enterZoom: 2, ...extra });

/** A zone on a map, as a hidden area or as fog: hidden in `a`, seen in `b`. */
type Hides = "area" | "fog";
const WAYS: Hides[] = ["area", "fog"];

function resolve(maps: MapV2[], on: string, zone: Point[], hides: Hides, notes: WorldNote[] = []) {
  const lair: RegionV2 = { id: "lair", name: "The Lair", points: zone, visibility: HIDDEN_IN_A };
  const all = maps.map((m) =>
    m.id === on && hides === "area" ? { ...m, regions: [...(m.regions ?? []), lair] } : m,
  );
  const size = maps.find((m) => m.id === on)!;
  const fogged: CampaignMapV2 = {
    state: "fogged",
    reveals: [rect(0, 0, size.width, size.height)],
    conceals: [zone],
  };
  const open = Object.fromEntries(maps.map((m) => [m.id, OPEN]));
  const model: CampaignResolverModel = {
    worlds: [{ world: { id: "w", name: "World" }, maps: all }],
    campaigns: [
      { id: "a", name: "A", notes: "vault", maps: hides === "fog" ? { ...open, [on]: fogged } : open },
      { id: "b", name: "B", notes: "vault", maps: open },
    ],
  };
  const verdicts = (campaign: string) => {
    const r = resolveCampaign(model, notes, campaign);
    return { r, of: (id: string) => r.maps.find((m) => m.id === id)! };
  };
  return { a: verdicts("a"), b: verdicts("b") };
}

/** What the verdict says when ground of `on` hides a map. */
const hiddenBy = (hides: Hides, on: string, picture = false) => ({
  ships: false,
  reason: hides === "fog" ? "ground-fogged" : "ground-in-hidden-region",
  over: {
    map: on,
    mapName: `Map ${on}`,
    picture,
    ...(hides === "area" ? { area: "The Lair" } : {}),
  },
});

describe.each(WAYS)("a map past its parent's edge, over %s of the map above that", (hides) => {
  // Land is 700..900 of top; the town goes on to 960, over a zone that starts at 920.
  const top = map("top");
  const land = child("land", "top", frame(700, 100, 200));
  const town = child("town", "land", frame(900, 400, 400, 200), {
    height: 500,
    pins: [{ note: "n", x: 5, y: 5, visibility: "player" }],
  });
  const inn = child("inn", "town", frame(10, 10, 20));
  const ZONE = rect(920, 150, 990, 250);

  it("stays out with all that hangs on it, and says why; the other campaign gets it", () => {
    const { a, b } = resolve([top, land, town, inn], "top", ZONE, hides);
    expect(a.of("land").ships).toBe(true);
    expect(a.of("town")).toMatchObject(hiddenBy(hides, "top"));
    expect(a.of("inn").reason).toBe("parent-hidden");
    expect(a.r.frames.find((f) => f.map === "town")?.ships).toBe(false);
    expect(a.r.pins[0].reason).toBe("map-hidden");
    expect(a.r.mustNotShip.ids).toEqual(expect.arrayContaining(["town", "inn"]));
    expect(b.r.maps.every((m) => m.ships)).toBe(true);
  });

  it("stays out when it covers the zone whole: no map between them is drawn round it", () => {
    const { a, b } = resolve([top, land, town], "top", rect(920, 190, 940, 210), hides);
    expect(a.of("town")).toMatchObject(hiddenBy(hides, "top"));
    expect(b.of("town").ships).toBe(true);
  });

  it("is found from any depth", () => {
    const shed = child("shed", "inn", frame(5000, 0, 1000)); // far past the inn, over the zone
    const deep = [top, land, child("town", "land", frame(700, 400, 200)), inn, shed];
    // shed: 5..6 inns right of the inn's corner, so town 110..130, land 722..726, top 844.4..845.2.
    const { a, b } = resolve(deep, "top", rect(844.5, 150, 844.9, 250), "area");
    expect(a.of("shed").ships).toBe(false);
    expect(b.of("shed").ships).toBe(true);
  });

  it("ships past the edge of the outermost map, and beside the zone", () => {
    const coast = child("land", "top", frame(900, 100, 200)); // half of it is off top
    const off = child("town", "land", frame(600, 400, 200)); // all of it is
    const { a } = resolve([top, coast, off], "top", rect(0, 0, 100, 100), hides);
    expect(a.r.maps.map((m) => m.ships)).toEqual([true, true, true]);
    const beside = resolve([top, land, town], "top", rect(961, 150, 990, 250), hides);
    expect(beside.a.of("town").ships).toBe(true);
  });
});

describe.each(WAYS)("a picture past its map's edge, over %s", (hides) => {
  // The town is 400..600 of land; its picture goes on to 700.
  const land = map("land");
  const ZONE = rect(620, 450, 680, 550);
  const town = (layers: LayerV2[], extra: Partial<MapV2> = {}) =>
    child("town", "land", frame(400, 400, 200), { layers, ...extra });

  it("keeps the map out; the other campaign gets it", () => {
    const { a, b } = resolve([land, town([layer(0, 0, 1500, 1000)])], "land", ZONE, hides);
    expect(a.of("town")).toMatchObject(hiddenBy(hides, "land", true));
    expect(b.of("town").ships).toBe(true);
  });

  it("keeps the map out also when it covers the zone whole and the map itself doesn't", () => {
    const wide = [layer(-500, -500, 2500, 2500)];
    expect(resolve([land, town(wide)], "land", ZONE, hides).a.of("town").ships).toBe(false);
  });

  it("counts on every map above", () => {
    const top = map("top");
    const inTop = child("land", "top", frame(100, 100, 100));
    const edge = child("town", "land", frame(800, 400, 200), { layers: [layer(0, 0, 1500, 1000)] });
    const { a, b } = resolve([top, inTop, edge], "top", rect(203, 100, 209, 200), hides);
    expect(a.of("land").ships).toBe(true);
    expect(a.of("town")).toMatchObject(hiddenBy(hides, "top", true));
    expect(b.of("town").ships).toBe(true);
  });

  it("is no matter while it stays on its map or beside the zone", () => {
    for (const layers of [[layer(0, 0, 1000, 1000)], [layer(0, 0, 1090, 1000)]])
      expect(resolve([land, town(layers)], "land", ZONE, hides).a.of("town").ships).toBe(true);
  });

  it("is judged by what is past the edge alone: the rest follows the map it is on", () => {
    // The town is drawn round the lair, which rule 9 lets ship; its picture is half a pixel too wide.
    const lair = rect(480, 480, 520, 520);
    const wide = (by: number) => [layer(-by, -by, 1000 + 2 * by, 1000 + 2 * by)];
    expect(resolve([land, town(wide(0.5))], "land", lair, "area").a.of("town").ships).toBe(true);
    expect(resolve([land, town(wide(500))], "land", lair, "area").a.of("town").ships).toBe(true);
    // Every side of it counts.
    for (const [x, y] of [[350, 500], [650, 500], [500, 350], [500, 650]]) // prettier-ignore
      expect(
        resolve([land, town(wide(500))], "land", rect(x - 9, y - 9, x + 9, y + 9), hides).a.of("town"),
      ).toMatchObject(hiddenBy(hides, "land", true));
  });

  it("counts the copies beside a map that wraps, and the ground's own copies", () => {
    const own = [layer(0, 0, 1000, 1000)];
    const wraps = resolve([land, town(own, { wrapX: true })], "land", ZONE, hides);
    const { over } = hiddenBy(hides, "land", true);
    expect(wraps.a.of("town").over).toEqual({ ...over, copy: true });
    expect(wraps.b.of("town").ships).toBe(true);
    // The quay goes past land's right edge, over the copy of land's left strip.
    const quay = child("quay", "land", frame(950, 400, 100));
    const strip = rect(0, 400, 40, 600);
    expect(resolve([land, quay], "land", strip, hides).a.of("quay").ships).toBe(true);
    const round = resolve([map("land", { wrapX: true }), quay], "land", strip, hides);
    expect(round.a.of("quay").ships).toBe(false);
    expect(round.b.of("quay").ships).toBe(true);
  });
});

describe("a map inside one that is drawn round a hidden area", () => {
  // The city is 300..700 of land and the lair 450..550, which is 375..625 of the city.
  const LAIR = rect(450, 450, 550, 550);
  const land = map("land");
  const city = child("city", "land", frame(300, 300, 400));
  const on = (at: FrameV2) => {
    const cellar = child("cellar", "ward", frame(10, 10, 10));
    return resolve([land, city, child("ward", "city", at), cellar], "land", LAIR, "area");
  };

  it("stays out when it lies on the hidden ground, whole or in part", () => {
    for (const at of [frame(400, 400, 100), frame(600, 600, 100), frame(375, 375, 250)]) {
      const { a, b } = on(at);
      expect(a.of("city").ships).toBe(true); // what the exception is for
      expect(a.of("ward")).toMatchObject(hiddenBy("area", "land"));
      expect(a.of("cellar").reason).toBe("parent-hidden");
      expect(b.of("ward").ships && b.of("cellar").ships).toBe(true);
    }
  });

  it("ships beside the hidden ground, and when it is drawn round it as well", () => {
    expect(on(frame(10, 10, 100)).a.of("ward").ships).toBe(true);
    const round = on(frame(300, 300, 400));
    expect(round.a.of("ward").ships).toBe(true);
    // The cellar is in the ward's corner, off the lair.
    expect(round.a.of("cellar").ships).toBe(true);
  });
});

describe("the ground is where the canvas draws it", () => {
  // Turned and scaled at each level, and one frame of other proportions than its map.
  const maps = [
    map("top", { width: 2000, height: 1500 }),
    child("land", "top", frame(600, 400, 500, 300, 33), { width: 1200, height: 800 }),
    child("town", "land", frame(900, 500, 300, 300, -70), { width: 900, height: 600 }),
    child("inn", "town", frame(860, 100, 900, 600), { width: 600, height: 400 }),
  ];
  const tree = buildMapTree({
    maps: maps.map((m) => ({ ...m, regions: undefined, layers: [] })),
    ocean: {
      width: 9000,
      height: 9000,
      sea: "default",
      onOcean: [{ map: "top", x: 0, y: 0, scale: 1 }],
    },
  } as unknown as AtlasProject);
  const place = placeInView(tree, { kind: "map", mapId: "top" }, "inn")!;
  const spot = (p: Point): Point[] => {
    const [x, y] = apply(place, p);
    return rect(x - 0.5, y - 0.5, x + 0.5, y + 0.5);
  };

  it.each(WAYS)("%s under any part of it keeps it out, and just beside it doesn't", (hides) => {
    // The inn goes far past the town's edge. In its own pixels:
    const under: Point[] = [[500, 200], [590, 10], [590, 390], [450, 390]]; // prettier-ignore
    const beside: Point[] = [[300, -25], [625, 200], [300, 425], [625, 425]]; // prettier-ignore
    const only = (p: Point) => {
      // A spot that hides the town too says nothing about the inn.
      const { a } = resolve(maps, "top", spot(p), hides);
      return a.of("town").ships ? a.of("inn").ships : null;
    };
    const covered = under.map(only).filter((x) => x !== null);
    expect(covered.length).toBeGreaterThan(1);
    expect(covered.every((x) => x === false)).toBe(true);
    const free = beside.map(only).filter((x) => x !== null);
    expect(free.length).toBeGreaterThan(1);
    expect(free.every((x) => x === true)).toBe(true);
  });

  it("rounding hides nothing: a map as large as its parent ships wherever that does", () => {
    for (let i = 1; i <= 40; i++) {
      const side = 1000 / (i + 7);
      const own = { width: 997, height: 997 };
      const whole = frame(0, 0, 997);
      const maps = [
        map("top"),
        child("land", "top", frame(0.1, 0.1, side), own),
        child("town", "land", whole, own),
        child("inn", "town", whole, own),
      ];
      // It ends where land starts.
      const beside = rect(0, 0, 0.1, SIZE);
      for (const hides of WAYS) {
        const { a } = resolve(maps, "top", beside, hides);
        expect(a.r.maps.map((m) => m.ships), `${hides} ${i}`).toEqual([true, true, true, true]);
      }
    }
  });
});

it("an area hidden only by its note hides a map two levels down too", () => {
  const top = map("top", {
    regions: [{ id: "gate", name: "", points: rect(920, 150, 990, 250), visibility: "player", entityId: "n" }],
  });
  const maps = [
    top,
    child("land", "top", frame(700, 100, 200)),
    child("town", "land", frame(900, 400, 400)),
  ];
  const note = (visibility: "dm" | "player"): WorldNote[] => [
    { world: "w", note: { id: "n", title: "N", aliases: [], visibility, atlas: {} } },
  ];
  const far = rect(0, 0, 10, 10);
  expect(resolve(maps, "top", far, "area", note("dm")).a.of("town").over?.area).toBe("gate");
  expect(resolve(maps, "top", far, "area", note("player")).a.of("town").ships).toBe(true);
});

// Pins, areas, routes and sounds of a map that ships ------------------------------------------

const player = (id: string): WorldNote => ({
  world: "w",
  note: { id, title: `Note ${id}`, aliases: [], visibility: "player", atlas: {} },
});
const NOTES = ["on", "off"].map(player);
const pin = (note: string, x: number, y: number) => ({ note, x, y, visibility: "player" as const });
const line = (id: string, waypoints: RouteV2["waypoints"]): RouteV2 => ({
  id,
  name: `Route ${id}`,
  visibility: "player",
  waypoints,
});
const area = (id: string, points: Point[], extra: Partial<RegionV2> = {}): RegionV2 => ({
  id,
  name: `Area ${id}`,
  points,
  visibility: "player",
  ...extra,
});
const sound = (id: string, extra: object) => ({
  id,
  name: `Sound ${id}`,
  visibility: "player" as const,
  bed: { src: "audio/s.ogg" },
  ...extra,
});

/** One of each on the spot (x, y) of a map, and one of each at (100, 100). */
const itemsAt = (x: number, y: number): Partial<MapV2> => {
  const round = (px: number, py: number, by: number) => rect(px - by, py - by, px + by, py + by);
  return {
    pins: [pin("on", x, y), pin("off", 100, 100)],
    regions: [
      area("on", round(x, y, 20), { entityId: "on" }),
      area("off", round(100, 100, 20)),
    ],
    routes: [
      line("on", [[100, 100], [x, y + 5], [100, 200]]), // prettier-ignore
      line("across", [[x - 300, y], [x + 300, y]]), // prettier-ignore
      line("stops", [{ entityId: "on" }, [100, 100]]),
      line("off", [{ entityId: "off" }, [100, 200]]),
    ],
    sound: [
      sound("on", { points: round(x, y, 20) }),
      sound("rides", { regionId: "on" }),
      sound("off", { points: round(100, 100, 20) }),
    ],
  };
};
type Resolution = ReturnType<typeof resolve>["a"]["r"];
const reasonsOn = (r: Resolution, on: string) => ({
  pins: r.pins.filter((v) => v.map === on).map((v) => v.reason),
  regions: r.regions.filter((v) => v.map === on).map((v) => v.reason),
  routes: r.routes.filter((v) => v.map === on).map((v) => v.reason),
  sound: r.sound.filter((v) => v.map === on).map((v) => v.reason),
});
const allShip = (r: Resolution, on: string) =>
  Object.values(reasonsOn(r, on)).flat().every((x) => x === "ships"); // prettier-ignore

/** The things on the spot are out, for this ground; those beside it are not. */
function expectOnlyOnIsOut(r: Resolution, on: string, hides: Hides, over: string) {
  const why = hides === "fog" ? "ground-fogged" : "ground-in-hidden-region";
  expect(reasonsOn(r, on)).toEqual({
    pins: [why, "ships"],
    regions: [why, "ships"],
    routes: [why, why, "waypoint-hidden", "ships"],
    sound: [why, "region-hidden", "ships"],
  });
  const ground = hiddenBy(hides, over).over;
  const said = (list: readonly { id?: string; map: string; over?: unknown }[], id = "on") =>
    list.find((v) => v.map === on && (v.id ?? "on") === id)!.over;
  expect(said(r.pins)).toEqual({ ...ground, pin: true });
  for (const list of [r.regions, r.routes, r.sound]) expect(said(list)).toEqual(ground);
  expect(r.mustNotShip.ids).toEqual(expect.arrayContaining(["on", "across", "stops", "rides"]));
  expect(r.mustNotShip.ids).not.toContain("off");
  // The note itself still ships, so the area's note is no secret name; its place is.
  expect(r.mustNotShip.names).not.toContain("Note on");
  expect(r.mustNotShip.pinLocations.map((p) => p.note)).toContain("on");
  expect(r.searchOnlyNotes).toEqual(["on"]);
  expect(r.hiddenPinNotes).toEqual(
    hides === "fog" ? [] : [{ note: "on", regions: [{ map: over, region: "lair" }] }],
  );
}

describe.each(WAYS)("what sits on a map past its edge, over %s of a map above", (hides) => {
  // The town is 200..300 of land, and its spot (2000, 500) is land's (400, 250).
  const land = map("land");
  const town = child("town", "land", frame(200, 200, 100), itemsAt(2000, 500));
  const ZONE = rect(395, 245, 405, 255);

  it("stays out, with what goes with it; the other campaign gets it all", () => {
    const { a, b } = resolve([land, town], "land", ZONE, hides, NOTES);
    expect(a.of("town").ships).toBe(true);
    expectOnlyOnIsOut(a.r, "town", hides, "land");
    expect(allShip(b.r, "town")).toBe(true);
  });

  it("is found from any depth", () => {
    const top = map("top");
    // The spot is land's (1200, 250), past its edge as well: top's (620, 525).
    const inTop = child("land", "top", frame(500, 500, 100));
    const far = child("town", "land", frame(200, 200, 100), itemsAt(10000, 500));
    const { a, b } = resolve([top, inTop, far], "top", rect(619.5, 524.5, 620.5, 525.5), hides, NOTES);
    expect(a.of("town").ships).toBe(true);
    expectOnlyOnIsOut(a.r, "town", hides, "top");
    expect(allShip(b.r, "town")).toBe(true);
  });

  it("ships beside the zone, and past the edge of the map above", () => {
    expect(allShip(resolve([land, town], "land", rect(600, 600, 700, 700), hides, NOTES).a.r, "town")).toBe(true);
    const edge = child("town", "land", frame(850, 200, 100), itemsAt(2000, 500)); // (1050, 250)
    expect(allShip(resolve([land, edge], "land", rect(500, 500, 600, 600), hides, NOTES).a.r, "town")).toBe(true);
  });

  it("counts on the copies beside a map that wraps, its own and the ground's", () => {
    const own = child("town", "land", frame(300, 200, 100), { ...itemsAt(500, 500), wrapX: true });
    const beside = rect(445, 245, 455, 255); // the copy of (500, 500) to the right
    const { a, b } = resolve([land, own], "land", beside, hides, NOTES);
    expect(a.r.pins[0].over).toEqual({ ...hiddenBy(hides, "land").over, pin: true, copy: true });
    expect(a.r.pins[1].ships && b.r.pins[0].ships).toBe(true);

    const globe = map("land", { wrapX: true });
    const edge = child("town", "land", frame(850, 200, 100), itemsAt(2000, 500)); // (1050, 250) is (50, 250)
    const strip = rect(40, 240, 60, 260);
    expect(resolve([land, edge], "land", strip, hides, NOTES).a.r.pins[0].ships).toBe(true);
    const round = resolve([globe, edge], "land", strip, hides, NOTES);
    expect(round.a.r.pins.map((v) => v.ships)).toEqual([false, true]);
    expect(round.b.r.pins.every((v) => v.ships)).toBe(true);
  });

  it("stays out when its place can't be read", () => {
    const bad = child("town", "land", frame(200, 200, 100), {
      pins: [pin("on", NaN, 1)],
      regions: [area("on", [[NaN, 0], [1, 0], [1, 1]])], // prettier-ignore
      sound: [sound("on", { points: [[0, 0], [1, NaN], [1, 1]] })], // prettier-ignore
    });
    const { a, b } = resolve([land, bad], "land", ZONE, hides, NOTES);
    expect(Object.values(reasonsOn(a.r, "town")).flat()).not.toContain("ships");
    expect(b.r.pins[0].ships).toBe(true);
  });
});

describe("what sits on a map that is drawn round a hidden area", () => {
  // The city is 300..700 of land and the lair 450..550, which is 375..625 of the city.
  const land = map("land");
  const LAIR = rect(450, 450, 550, 550);
  const city = (extra: Partial<MapV2>) => child("city", "land", frame(300, 300, 400), extra);

  it("stays out where it lies on the hidden ground, on the city and on a map further in", () => {
    const { a, b } = resolve([land, city(itemsAt(500, 500))], "land", LAIR, "area", NOTES);
    expect(a.of("city").ships).toBe(true);
    expectOnlyOnIsOut(a.r, "city", "area", "land");
    expect(allShip(b.r, "city")).toBe(true);

    const ward = child("ward", "city", frame(200, 200, 600), itemsAt(500, 500));
    const deep = resolve([land, city({}), ward], "land", LAIR, "area", NOTES);
    expect(deep.a.of("ward").ships).toBe(true);
    expectOnlyOnIsOut(deep.a.r, "ward", "area", "land");
    expect(allShip(deep.b.r, "ward")).toBe(true);
  });

  it("counts a pin on its edge as in it, and lets an area drawn round it ship", () => {
    const { r } = resolve(
      [
        land,
        city({
          pins: [pin("on", 375, 500), pin("off", 374, 500)],
          regions: [
            area("wall", rect(300, 300, 700, 700)),
            area("quarter", rect(300, 300, 500, 500)),
            area("next", rect(100, 375, 375, 625)),
          ],
        }),
      ],
      "land",
      LAIR,
      "area",
      NOTES,
    ).a;
    expect(r.pins.map((v) => v.ships)).toEqual([false, true]);
    const ships = Object.fromEntries(r.regions.map((v) => [v.id, v.ships]));
    expect(ships).toEqual({ lair: false, wall: true, quarter: false, next: true });
  });

  it("keeps an area out for a thin overlap, also with two corners almost on one spot", () => {
    // 0.05 px into the lair, which starts at 375.
    const field = (gap: number): Point[] => [...rect(100, 375, 375.05, 625).slice(0, 3), [375.05, 625 + gap], [100, 625]]; // prettier-ignore
    for (const gap of [0, 1e-9, 0.0005, 0.01, 5]) {
      const own = { regions: [area("field", field(gap))], sound: [sound("wind", { points: field(gap) })] };
      const { r } = resolve([land, city(own)], "land", LAIR, "area", NOTES).a;
      expect(r.regions.find((v) => v.id === "field")!.ships, `area, ${gap}`).toBe(false);
      expect(r.sound[0].ships, `sound, ${gap}`).toBe(false);
    }
  });

  it("an area so hidden hides nothing itself", () => {
    const { r } = resolve(
      [land, city({ regions: [area("quarter", rect(100, 100, 500, 500))], pins: [pin("off", 200, 200)] })],
      "land",
      LAIR,
      "area",
      NOTES,
    ).a;
    expect(r.regions.find((v) => v.id === "quarter")!.ships).toBe(false);
    expect(r.pins[0].ships).toBe(true);
  });
});

it.each(WAYS)("a pin is tested where the canvas draws it, on a turned map over %s", (hides) => {
  const maps = [
    map("top", { width: 2000, height: 1500 }),
    child("land", "top", frame(600, 400, 500, 300, 33), { width: 1200, height: 800 }),
    child("town", "land", frame(300, 300, 300, 300, -70), {
      width: 900,
      height: 600,
      pins: [pin("on", 1566, 2927)],
    }),
  ];
  const tree = buildMapTree({
    maps: maps.map((m) => ({ ...m, regions: undefined, layers: [] })),
    ocean: {
      width: 9000,
      height: 9000,
      sea: "default",
      onOcean: [{ map: "top", x: 0, y: 0, scale: 1 }],
    },
  } as unknown as AtlasProject);
  const [x, y] = apply(placeInView(tree, { kind: "map", mapId: "top" }, "town")!, [1566, 2927]);
  const near = (dx: number) =>
    resolve(maps, "top", rect(x + dx - 1, y - 1, x + dx + 1, y + 1), hides, NOTES).a;
  expect(near(0).of("town").ships).toBe(true);
  expect(near(0).r.pins[0].ships).toBe(false);
  for (const dx of [-1.5, 1.5]) expect(near(dx).r.pins[0].ships).toBe(true);
});

it("rounding hides no area or sound that only shares an edge with hidden ground", () => {
  for (let i = 1; i <= 40; i++) {
    const side = 300 / (i + 7);
    const field = rect(1300, 100, 1600, 900);
    const maps = [
      map("top"),
      child("land", "top", frame(0.1, 0.1, side), { width: 997, height: 997 }),
      child("town", "land", frame(0, 0, 997), {
        regions: [area("field", field)],
        sound: [sound("wind", { points: field })],
      }),
    ];
    // Between the town's edge and the field, which starts where this ends.
    const between = rect(0.1 + side * 1.2, 0, 0.1 + side * 1.3, SIZE);
    for (const hides of WAYS) {
      const { a } = resolve(maps, "top", between, hides);
      expect(allShip(a.r, "town"), `${hides} ${i}`).toBe(true);
    }
  }
});
