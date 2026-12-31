// @vitest-environment jsdom
/** The commands behind the map tools (R-71), checked with the build's own rules. */
import { setOceanSound } from "@/editor/model/sound";
import { describe, expect, it } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { addMaps, newMapIds } from "@/editor/model/addMaps";
import * as c from "@/editor/model/commands";
import { fogShapes, removeFogShape } from "@/editor/model/fogShapes";
import * as l from "@/editor/model/layers";
import * as e from "@/editor/model/mapEdits";
import { itemsOnMap, matches, NO_FILTER } from "@/editor/model/onMap";
import * as place from "@/editor/model/placeLayer";
import { dragCorner } from "@/editor/model/rect";
import { routePoints } from "@/editor/model/routePoints";
import { shift } from "@/editor/model/shift";
import { stackingOf, stackMap } from "@/editor/model/stacking";
import { isSvg, sizedSvg } from "@/editor/model/svgMap";
import { underFog } from "@/editor/model/underFog";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { deleteWorld, worldInUse } from "@/editor/model/world";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

const M = "quessaly-world";
const O = "oskmark";
const ROAD = "gull-road";
const map = (s: SourceSet, id = M) => c.findMap(s, id)!.map;
const road = (s: SourceSet) => map(s).routes!.find((r) => r.id === ROAD)!;
const sees = (s: SourceSet, route = ROAD, id = M) =>
  s.atlas.campaigns.filter((x) => campaignVerdicts(s, TEST_NOTES, x).route(id, route) === null);

describe("a route's points", () => {
  it("one is added between two, and taken away again", () => {
    const more = runCommand(testSet(), e.insertWaypoint(M, ROAD, 0, [100.04, 250]));
    expect(road(more).waypoints).toEqual([[60, 300], [100, 250], [260, 220], [320, 140]]); // prettier-ignore
    const back = runCommand(more, e.removeWaypoint(M, ROAD, 1));
    expect(road(back)).toEqual(road(testSet()));
  });

  it("two are the fewest", () => {
    const two = e.removeWaypoint(M, ROAD, 0)(testSet());
    expect(() => e.removeWaypoint(M, ROAD, 0)(two)).toThrow("at least 2");
  });

  it("a stop follows its pin", () => {
    const set = runCommand(testSet(), e.setWaypoint(M, ROAD, 0, { entityId: "the-lantern-arch" }));
    const moved = runCommand(set, c.movePin(M, 0, [10, 20]));
    expect(routePoints(map(moved), road(moved))[0]).toEqual([10, 20]);
  });

  it("a point drawn right on a pin is a stop, but not on a note's second pin", () => {
    const set = runCommand(testSet(), c.addPin(M, "the-lantern-arch", [20, 20]));
    const drawn = runCommand(set, c.addRoute(M, "r", { name: "R" }, [[150, 345], [20, 20]])); // prettier-ignore
    expect(map(drawn).routes!.at(-1)!.waypoints).toEqual([
      { entityId: "the-lantern-arch" },
      [20, 20],
    ]);
  });

  it("the DM's words about it are kept, and gone when emptied", () => {
    const set = runCommand(testSet(), c.updateRoute(M, ROAD, { description: "Wolves" }));
    expect(road(set).description).toBe("Wolves");
    const empty = runCommand(set, c.updateRoute(M, ROAD, { description: " " }));
    expect("description" in road(empty)).toBe(false);
  });
});

describe("maps that overlap", () => {
  const ocean = (s: SourceSet) => s.atlas.onOcean.map((p) => p.map);
  const I = "skerrow-isles";

  it("on the ocean: the last one lies on top, and either can", () => {
    expect(stackingOf(testSet(), I)).toEqual({ over: [], under: [] });
    const on = { map: I, x: 300, y: 400, scale: 1, rotation: 0 };
    const set = runCommand(testSet(), c.setPlacement(on));
    expect(stackingOf(set, I)).toEqual({ over: ["Quessaly"], under: [] });
    expect(stackingOf(set, M)).toEqual({ over: [], under: [map(set, I).name] });
    const back = runCommand(set, stackMap(I, "back"));
    expect(ocean(back)).toEqual([I, M]);
    expect(stackingOf(back, I)).toEqual({ over: [], under: ["Quessaly"] });
    expect(runCommand(back, stackMap(I, "front")).atlas).toEqual(set.atlas);
  });

  it("inside a map: only those beside it change places", () => {
    const set = testSet();
    const ids = (s: SourceSet) => s.worlds.get("quessaly")!.maps.map((m) => m.id);
    const frame = map(set, "brindlecross").frame!;
    const over = runCommand(set, c.setFrame("tallowford", frame));
    expect(stackingOf(over, "tallowford").over).toEqual(["Brindlecross"]);
    const back = runCommand(over, stackMap("tallowford", "back"));
    expect(stackingOf(back, "tallowford")).toEqual({ over: [], under: ["Brindlecross"] });
    expect(ids(back).slice(0, 4)).toEqual([M, O, "tallowford", "brindlecross"]);
    const front = runCommand(back, stackMap("tallowford", "front"));
    expect(stackingOf(front, "tallowford").over).toEqual(["Brindlecross"]);
    // Alone inside its map: nothing to change places with.
    expect(ids(stackMap(O, "back")(set))).toEqual(ids(set));
  });
});

describe("a world", () => {
  it("can be deleted when it is empty, and only then", () => {
    const image = { src: "images/a.png", width: 10, height: 10 };
    const scale = { unitsPerPixel: 1, unitLabel: "px" };
    const where = { kind: "ocean", world: { id: "isles", newName: "The Isles" } } as const;
    const set = runCommand(testSet(), c.addMap({ id: "a", name: "A", image, scale, where }));
    expect(() => deleteWorld("isles", [])(set)).toThrow("1 map");
    const empty = runCommand(set, c.deleteMap("a"));
    const note = { ...TEST_NOTES[0], world: "isles" };
    expect(() => deleteWorld("isles", [note])(empty)).toThrow("1 note");
    expect(worldInUse(empty, TEST_NOTES, "isles")).toBeNull();
    expect(runCommand(empty, deleteWorld("isles", TEST_NOTES))).toEqual(testSet());
    const heard = setOceanSound({ world: "isles", bed: { src: "audio/sea.ogg" } })(empty);
    expect(worldInUse(heard, [], "isles")).toBe("It still has the sound of the sea.");
  });
});

describe("what is still under fog", () => {
  const names = (s: SourceSet, campaign = "sandbox", id = O) =>
    underFog(s, map(s, id), campaignVerdicts(s, TEST_NOTES, campaign), (i) => `pin ${i}`);

  it("has routes, areas and sounds too, by the build's reasons", () => {
    const cover = c.paintFog("sandbox", O, [[[0, 0], [600, 0], [600, 400], [0, 400]]], "cover"); // prettier-ignore
    const drawn = [
      c.addRoute(O, "r1", { name: "Long Walk" }, [[10, 10], [50, 50]]), // prettier-ignore
      c.setVisibility({ kind: "route", mapId: O, routeId: "r1" }, "sandbox", "player"),
      c.addRoute(O, "r2", { name: "Secret Walk" }, [[10, 10], [50, 50]]), // prettier-ignore
      cover,
    ].reduce(runCommand, testSet());
    const list = names(drawn).join("\n");
    expect(list).toContain("Long Walk (route, shown once");
    expect(list).toContain("Heron Flats (area, shown once");
    expect(list).toContain("pin 0");
    // Hidden for another reason: clearing the fog won't show it.
    expect(list).not.toContain("Secret Walk");
    expect(list).not.toContain("Murkwater");
    // In the hidden Murkwater, so clearing the fog doesn't show these either.
    expect(list).not.toContain("pin 1");
    expect(list).not.toContain("Eel Path");
    expect(list).not.toContain("Frog Chorus");
    expect(list).not.toContain("Mirefold");
  });

  it("has a map whose picture goes past its edge into the fog", () => {
    const B = "brindlecross"; // 80..180 of Oskmark, whose fog starts at 300
    const wide = (width: number) => (s: SourceSet) =>
      c.withMap(s, B, (m) => ({ ...m, layers: m.layers.map((x) => ({ ...x, width })) }));
    const shown = runCommand(
      testSet(),
      c.setVisibility({ kind: "map", mapId: B }, "sandbox", "player"),
    );
    expect(names(runCommand(shown, wide(800))).join()).not.toContain("Brindlecross");
    const past = runCommand(shown, wide(1200));
    expect(names(past)).toContain("Brindlecross (map, shown once all of it is clear)");
    expect(campaignVerdicts(past, TEST_NOTES, "sandbox").map(B)).toBe(
      "Its picture goes past its edge, over ground under fog on Oskmark. Make the picture smaller, or move the map.",
    );
  });

  it("has what sits on a map further in, past its edge", () => {
    const B = "brindlecross"; // 80..180 of Oskmark, whose fog starts at 300
    const item = { visibility: "player" as const };
    const s = c.withMap(testSet(), B, (m) => ({
      ...m,
      visibility: "player",
      pins: [...m.pins!, { note: "haskel-thimbleby", x: 1000, y: 10, ...item }],
      routes: [{ id: "out", name: "Out Road", waypoints: [[5, 5], [1000, 5]], ...item }], // prettier-ignore
      regions: [
        { id: "far", name: "Far Field", points: [[990, 5], [1010, 5], [1010, 20]], ...item }, // prettier-ignore
      ],
    }));
    const list = names(s).filter((x) => x.includes("Brindlecross"));
    expect(list).toEqual([
      "pin 1 (pin on Brindlecross)",
      "Out Road (route on Brindlecross, shown once all of it is clear)",
      "Far Field (area on Brindlecross, shown once all of it is clear)",
    ]);
    expect(campaignVerdicts(s, TEST_NOTES, "sandbox").pin(B, 1)).toBe(
      "It lies over ground under fog on Oskmark. Move it off, or show that ground.",
    );
  });

  it("has a map that wraps, for the copy beside it", () => {
    const B = "brindlecross";
    const s = runCommand(
      testSet(),
      c.setVisibility({ kind: "map", mapId: B }, "sandbox", "player"),
    );
    // 150..250 of Oskmark, so the copy to its right is on the fog that starts at 300.
    const at = (wrapX: boolean) =>
      c.withMap(s, B, (m) => ({ ...m, wrapX, frame: { ...m.frame!, x: 150 } }));
    expect(campaignVerdicts(at(false), TEST_NOTES, "sandbox").map(B)).toBeNull();
    expect(campaignVerdicts(at(true), TEST_NOTES, "sandbox").map(B)).toBe(
      'It wraps, and the copy beside it lies over ground under fog on Oskmark. Turn off "East and west meet, as on a globe" in its settings, or move the map.',
    );
  });

  it("is what clearing all fog would show", () => {
    const cover = c.paintFog("sandbox", O, [[[0, 0], [600, 0], [600, 400], [0, 400]]], "cover"); // prettier-ignore
    const dark = runCommand(testSet(), cover);
    const items = (s: SourceSet) =>
      itemsOnMap(s, new Map(), map(s, O), (x) => campaignVerdicts(s, TEST_NOTES, x))
        .filter((x) => !x.hiddenFrom.includes("sandbox"))
        .map((x) => x.key);
    const clear = runCommand(dark, c.setMapState("sandbox", O, "open"));
    const shown = items(clear).filter((k) => !items(dark).includes(k));
    // A sound that follows an area is not named beside it.
    const named = shown.filter((k) => k !== "sound reed-whisper");
    expect(names(dark)).toHaveLength(named.length);
  });

  it("has a route that stops at a pin under fog, but not one at a pin hidden for good", () => {
    const stop = { entityId: map(testSet(), O).pins![0].note };
    const at = { kind: "pin", mapId: O, index: 0 } as const;
    const set = [
      c.addRoute(O, "r1", { name: "Pilgrim Way" }, [[310, 10], [590, 10]]), // prettier-ignore
      c.setVisibility({ kind: "route", mapId: O, routeId: "r1" }, "sandbox", "player"),
      e.setWaypoint(O, "r1", 0, stop),
      c.paintFog("sandbox", O, [[[0, 0], [600, 0], [600, 400], [0, 400]]], "cover"), // prettier-ignore
    ].reduce(runCommand, testSet());
    expect(names(set).join("\n")).toContain("Pilgrim Way (route");
    const gone = runCommand(set, c.setVisibility(at, "sandbox", "dm"));
    expect(names(gone).join("\n")).not.toContain("Pilgrim Way");
  });
});

describe("a stop that hid the route", () => {
  const change = (command: c.Command) => e.keepingHidden(TEST_NOTES, M, ROAD, command);
  const pinHiddenFrom = (campaign: string) => {
    const at = { kind: "pin", mapId: M, index: 0 } as const;
    const set = runCommand(testSet(), c.setVisibility(at, campaign, "dm"));
    return runCommand(set, e.setWaypoint(M, ROAD, 1, { entityId: "the-lantern-arch" }));
  };

  it.each([
    ["freed", e.setWaypoint(M, ROAD, 1, [260, 220])],
    ["removed", e.removeWaypoint(M, ROAD, 1)],
  ])("%s: players still don't get the route, and others keep it", (_, command) => {
    const set = pinHiddenFrom("main");
    const before = sees(set);
    expect(before).not.toContain("main");
    // Without the guard main would now see it.
    expect(sees(command(set))).toContain("main");
    expect(sees(runCommand(set, change(command)))).toEqual(before);
  });

  const WHOLE: [number, number][] = [[0, 0], [5000, 0], [5000, 5000], [0, 5000]]; // prettier-ignore
  const drop = e.removeWaypoint(M, ROAD, 1);

  it.each([
    ["an unfound map", c.setMapState("main", M, "unknown")],
    ["a map under fog", c.setMapState("main", M, "fogged")],
    ["a DM only map", c.setVisibility({ kind: "map", mapId: M }, "main", "dm")],
  ])("on %s: the route stays hidden once players see the map", (_, cover) => {
    const set = runCommand(pinHiddenFrom("main"), cover);
    const open = (s: SourceSet) =>
      [
        c.setMapState("main", M, "open"),
        c.setVisibility({ kind: "map", mapId: M }, "main", "player"),
      ].reduce(runCommand, s);
    // Without the guard main would see it then, though nothing changes now.
    expect(sees(drop(set))).not.toContain("main");
    expect(sees(open(drop(set)))).toContain("main");
    const after = runCommand(set, change(drop));
    expect(sees(open(after))).toEqual(sees(open(set)));
  });

  it("the route stays hidden when another stop that hid it is shown later", () => {
    const pin = (index: number) => ({ kind: "pin", mapId: M, index }) as const;
    const set = [
      c.addPin(M, "gilda-moth", [260, 220]),
      e.setWaypoint(M, ROAD, 2, { entityId: "gilda-moth" }),
    ].reduce(runCommand, pinHiddenFrom("main"));
    const last = map(set).pins!.length - 1;
    const both = runCommand(set, c.setVisibility(pin(last), "main", "dm"));
    const show = c.setVisibility(pin(last), "main", "player");
    expect(sees(runCommand(drop(both), show))).toContain("main");
    expect(sees(runCommand(runCommand(both, change(drop)), show))).not.toContain("main");
  });

  it("a stop hidden only by fog: the route stays hidden when it now runs in the clear", () => {
    const stop = runCommand(testSet(), e.setWaypoint(M, ROAD, 1, { entityId: "the-lantern-arch" }));
    const around: [number, number][] = [[140, 335], [160, 335], [160, 355], [140, 355]]; // prettier-ignore
    const set = [
      c.setMapState("main", M, "fogged"),
      c.paintFog("main", M, [WHOLE], "reveal"),
      c.paintFog("main", M, [around], "cover"),
    ].reduce(runCommand, stop);
    const free = e.setWaypoint(M, ROAD, 1, [260, 220]);
    expect(sees(set)).not.toContain("main");
    expect(sees(free(set))).toContain("main");
    expect(sees(runCommand(set, change(free)))).not.toContain("main");
  });

  it("a stop players will see on a map not found yet changes nothing else", () => {
    const set = [
      e.setWaypoint(M, ROAD, 1, { entityId: "the-lantern-arch" }),
      c.setMapState("main", M, "unknown"),
    ].reduce(runCommand, testSet());
    const free = runCommand(set, change(e.setWaypoint(M, ROAD, 1, [260, 220])));
    expect(road(free)).toEqual(road(testSet()));
  });

  it("a stop players see changes nothing else when it goes", () => {
    const set = runCommand(testSet(), e.setWaypoint(M, ROAD, 1, { entityId: "the-lantern-arch" }));
    const free = runCommand(set, change(e.setWaypoint(M, ROAD, 1, [260, 220])));
    expect(road(free)).toEqual(road(testSet()));
  });
});

describe("copies and moves", () => {
  it("a copied area lies beside the first, with its look, seen by no players", () => {
    const set = runCommand(testSet(), e.copyRegion(M, "saltmeadow", "area-1"));
    const [old, copy] = map(set).regions!;
    expect(copy).toMatchObject({ id: "area-1", name: "Saltmeadow copy", visibility: "dm" });
    expect(copy.points).not.toEqual(old.points);
    for (const campaign of set.atlas.campaigns) {
      expect(campaignVerdicts(set, TEST_NOTES, campaign).region(M, "area-1")).not.toBeNull();
    }
  });

  it("a copied route keeps its stops, seen by no players", () => {
    const stop = { entityId: "the-lantern-arch" };
    const set = runCommand(testSet(), e.setWaypoint(M, ROAD, 1, stop));
    const copied = runCommand(set, e.copyRoute(M, ROAD, "route-1"));
    const copy = map(copied).routes!.at(-1)!;
    expect(copy.waypoints[1]).toEqual(stop);
    expect(copy.waypoints[0]).not.toEqual([60, 300]);
    expect(sees(copied, "route-1")).toEqual([]);
  });

  it("a moved shape stays whole on the map", () => {
    const size = { width: 100, height: 100 };
    const box: [number, number][] = [[10, 10], [30, 10], [30, 40]]; // prettier-ignore
    expect(shift(box, [5, 5], size)).toEqual([[15, 15], [35, 15], [35, 45]]); // prettier-ignore
    expect(shift(box, [-50, 500], size)).toEqual([[0, 70], [20, 70], [20, 100]]); // prettier-ignore
  });
});

describe("the fog's shapes", () => {
  it("are listed with the pins in them, and one can go", () => {
    const fog = (s: SourceSet) => s.campaigns.get("sandbox")!.maps[O];
    const hole = c.paintFog("sandbox", O, [[[10, 10], [50, 10], [50, 50], [10, 50]]], "cover"); // prettier-ignore
    const set = runCommand(testSet(), hole);
    const shapes = fogShapes(map(set, O), fog(set));
    expect(shapes.map((s) => s.list)).toEqual(["reveals", "conceals"]);
    expect(shapes[0].share).toBeCloseTo(0.5);
    expect(shapes[0].pins).toEqual([1, 2]);
    const dark = runCommand(set, removeFogShape("sandbox", O, "reveals", 0));
    expect(fog(dark).reveals).toEqual([]);
    expect(fog(dark).state).toBe("fogged");
    expect(() => removeFogShape("sandbox", O, "reveals", 0)(dark)).toThrow("gone");
  });
});

describe("the list of what is on a map", () => {
  const set = testSet();
  const notes = new Map(
    TEST_NOTES.map((n) => [n.id, n.id === "marra-quillon" ? { ...n, type: "npc", tags: ["fishing"] } : n]), // prettier-ignore
  );
  const items = itemsOnMap(set, notes, map(set, O), (x) => campaignVerdicts(set, TEST_NOTES, x));
  const found = (f: Partial<typeof NO_FILTER>) =>
    items.filter((x) => matches(x, { ...NO_FILTER, ...f })).map((x) => x.key);

  it("has every kind, with the campaigns that don't get it", () => {
    expect(new Set(items.map((x) => x.kind))).toEqual(
      new Set(["pin", "region", "route", "sound", "map"]),
    );
    expect(items.find((x) => x.key === "region the-murkwater")!.hiddenFrom).toEqual(
      set.atlas.campaigns,
    );
  });

  it("is filtered by name, kind, tag and who sees it", () => {
    expect(found({ query: "MARRA" })).toEqual(["pin 2"]);
    expect(found({ type: "npc" })).toEqual(["pin 2"]);
    expect(found({ tag: "fishing" })).toEqual(["pin 2"]);
    expect(found({ kind: "region", sees: "hidden main" })).toContain("region heron-flats");
    expect(found({ kind: "region", sees: "seen sandbox" })).toContain("region heron-flats");
    expect(found({ kind: "region", sees: "seen main" })).not.toContain("region heron-flats");
  });
});

describe("several maps at once", () => {
  const images = ["Cave", "Cave", "Tower"].map((name, i) => ({
    name,
    image: { src: `images/${i}.png`, width: 300, height: 200 },
    scale: { unitsPerPixel: 1, unitLabel: "px" },
  }));
  const withIds = (s: SourceSet) => {
    const ids = newMapIds(
      s,
      images.map((x) => x.name),
    );
    return images.map((x, i) => ({ ...x, id: ids[i] }));
  };
  const apart = (a: number[], b: number[]) =>
    a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1];

  it("inside a map: hidden, side by side, on it", () => {
    const set = testSet();
    const next = runCommand(set, addMaps(withIds(set), { kind: "inside", parent: O }));
    const made = ["cave", "cave-2", "tower"].map((id) => map(next, id));
    const boxes = made.map(({ frame: f }) => [f!.x, f!.y, f!.width, f!.height]);
    expect(made.every((m) => m.visibility === "dm" && m.parent === O)).toBe(true);
    expect(boxes.every((b, i) => boxes.every((d, j) => i === j || apart(b, d)))).toBe(true);
    expect(boxes.every(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= 600 && y + h <= 400)).toBe(true); // prettier-ignore
  });

  it("on the ocean, beside the maps that lie there", () => {
    const set = testSet();
    const there = set.atlas.onOcean[0];
    const m = map(set, there.map);
    const at: [number, number] = [
      there.x + (m.width * there.scale) / 2,
      there.y + (m.height * there.scale) / 2,
    ];
    const world = { id: "isles", newName: "The Isles" };
    const image = { src: "a.webp", width: 100, height: 100 };
    const next = runCommand(
      set,
      c.addMap({ id: "a", name: "A", image, scale: m.scale, where: { kind: "ocean", world, at } }),
    );
    const box = (p: (typeof next.atlas.onOcean)[number]) => {
      const { width, height } = map(next, p.map);
      return [p.x, p.y, width * p.scale, height * p.scale];
    };
    const mine = box(next.atlas.onOcean.at(-1)!);
    expect(next.atlas.onOcean.slice(0, -1).every((p) => apart(mine, box(p)))).toBe(true);
  });

  it("on the ocean, in one new world", () => {
    const set = testSet();
    const world = { id: "isles", newName: "The Isles" };
    const next = runCommand(set, addMaps(withIds(set), { kind: "ocean", world, at: [0, 0] }));
    expect(next.worlds.get("isles")!.maps).toHaveLength(3);
    expect(next.atlas.onOcean.slice(-3).every((p) => p.x >= 0 && p.y >= 0)).toBe(true);
  });
});

describe("placing a picture", () => {
  const on = { width: 600, height: 400 };
  const box = { x: 5, y: 5, width: 100, height: 50 };

  it("fits, centres, resets and scales it", () => {
    expect(place.fitWidth(on, box)).toEqual({ x: 0, y: 50, width: 600, height: 300 });
    expect(place.fitHeight(on, box)).toEqual({ x: -100, y: 0, width: 800, height: 400 });
    expect(place.centred(on, box)).toEqual({ x: 250, y: 175, width: 100, height: 50 });
    expect(place.asAdded(on, { width: 1200, height: 400 })).toEqual({
      x: 0,
      y: 100,
      width: 600,
      height: 200,
    });
    expect(place.scaled(box, 2)).toEqual({ x: -45, y: -20, width: 200, height: 100 });
  });

  it("a corner dragged with Alt leaves the middle where it was", () => {
    const r = { ...box, rotation: 0 };
    expect(dragCorner(r, 2, [155, 80], true, true)).toEqual({
      x: -45,
      y: -20,
      width: 200,
      height: 100,
      rotation: 0,
    });
  });

  it("has a name, and none when it is emptied", () => {
    const id = map(testSet()).layers[0].id;
    const set = runCommand(testSet(), l.updateLayer(M, id, { name: " Roads " }));
    expect(map(set).layers[0].name).toBe("Roads");
    expect("name" in map(runCommand(set, l.updateLayer(M, id, { name: "" }))).layers[0]).toBe(
      false,
    );
  });
});

describe("an SVG map", () => {
  const svg = (attrs: string, inside = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inside}</svg>`;

  it("gets the size asked for, with its own proportions", () => {
    expect(sizedSvg(svg('viewBox="0 0 200 100"'), 4000)).toMatchObject({ width: 4000, height: 2000 }); // prettier-ignore
    const drawn = sizedSvg(svg('width="10mm" height="20mm"'), 1000);
    expect(drawn).toMatchObject({ width: 500, height: 1000 });
    expect(drawn.svg).toContain('viewBox="0 0 10 20"');
  });

  it("is refused when it can't be drawn whole", () => {
    expect(() => sizedSvg(svg('width="100%"'), 1000)).toThrow("how large");
    expect(() => sizedSvg("<p>no</p>", 1000)).toThrow("can't be read");
    const outside = svg('viewBox="0 0 1 1"', '<image xlink:href="C:/secret.png"/>');
    expect(() => sizedSvg(outside, 1000)).toThrow("other files");
    const shape = svg('viewBox="0 0 1 1"', '<use href="signs.svg#tower"/>');
    expect(() => sizedSvg(shape, 1000)).toThrow("other files");
    const own = svg('viewBox="0 0 1 1"', '<image href="data:image/png;base64,AA"/>');
    expect(sizedSvg(own, 1000).width).toBe(1000);
  });

  it("is told by its type or its name", () => {
    expect(isSvg(new File([], "a.svg"))).toBe(true);
    expect(isSvg(new File([], "a.png", { type: "image/png" }))).toBe(false);
  });
});
