/** R-123, part 5: only what the version on the table holds goes there. */
import { expect, it } from "vitest";
import { markKey } from "../../../scripts/atlas/table/hidSomething";
import {
  readDmView,
  readTableAtlas,
  stillThere,
  whatTableGets,
} from "../../../scripts/atlas/table/whatTableGets";
import type { DmView } from "@/editor/table/types";

const atlas = readTableAtlas(
  JSON.stringify({
    ocean: { width: 1 },
    maps: [{ id: "isle", regions: [{ id: "bay" }] }, { id: "reef" }],
    entities: [{ id: "mill" }],
    placements: [{ mapId: "isle", entityId: "mill", x: 10.5, y: 20 }],
  }),
);
const NONE = new Map();
const view = (over: Partial<DmView> = {}): DmView => ({
  map: "isle",
  center: [1, 2],
  span: [3, 4],
  place: "mill",
  by: null,
  ...over,
});

it("sends a map and a note the players have, and the ocean", () => {
  expect(whatTableGets(view(), atlas, NONE)).toEqual({ send: view(), blocked: null });
  const sea = view({ map: null, place: null });
  expect(whatTableGets(sea, atlas, NONE)).toEqual({ send: sea, blocked: null });
});

it("sends nothing at all of a map they don't: hidden, another campaign's or unknown", () => {
  for (const map of ["thornhold", "of-another-campaign", ""]) {
    expect(whatTableGets(view({ map }), atlas, NONE)).toEqual({
      send: null,
      blocked: { kind: "map", id: map },
    });
  }
});

it("leaves a hidden note out, and still goes where the DM looks", () => {
  expect(whatTableGets(view({ place: "traitor" }), atlas, NONE)).toEqual({
    send: view({ place: null }),
    blocked: { kind: "note", id: "traitor" },
  });
});

it("stays where it is for a pin or an area players don't have, also when its note is theirs", () => {
  const mill = { kind: "pin", x: 10.5, y: 20 } as const;
  const bay = { kind: "area", id: "bay" } as const;
  for (const by of [mill, bay]) {
    expect(whatTableGets(view({ by }), atlas, NONE)).toEqual({ send: view({ by }), blocked: null });
  }
  for (const over of [
    { by: { ...mill, x: 11 } },
    { by: mill, map: "reef" },
    { by: mill, place: "traitor" },
    { by: { ...bay, id: "cove" } },
    { by: bay, map: "reef" },
  ]) {
    expect(whatTableGets(view(over), atlas, NONE)).toEqual({
      send: null,
      blocked: { kind: over.by.kind, id: over.place ?? "mill" },
    });
    // Its card closes on a table that has it open; the ground stays.
    expect(stillThere(view(over), atlas, NONE)).toEqual(view({ ...over, place: null, by: null }));
  }
  expect(stillThere(view({ by: mill }), atlas, NONE)).toEqual(view({ by: mill }));
  expect(stillThere(view({ map: "thornhold" }), atlas, NONE)).toBeNull();
});

it("takes a card that nothing was picked for as its hidden pin's, on that pin's map", () => {
  const marks = new Map([
    [markKey("reef", "mill"), "pin"],
    [markKey("isle", "mill"), "pin"],
    [markKey("isle", "inn"), "area"],
  ] as const);
  const inn = { ...atlas, notes: new Set(["mill", "inn"]) };
  for (const [map, place, kind] of [
    ["reef", "mill", "pin"],
    ["isle", "inn", "area"],
  ] as const) {
    const it = view({ map, place });
    expect(whatTableGets(it, inn, marks)).toEqual({ send: null, blocked: { kind, id: place } });
    expect(stillThere(it, inn, marks)).toEqual({ ...it, place: null });
  }
  // One of its pins there is the players'; its hidden one is on another map.
  for (const over of [{}, { map: null }]) {
    expect(whatTableGets(view(over), inn, marks)).toEqual({ send: view(over), blocked: null });
  }
  const areaOnly = readTableAtlas(
    JSON.stringify({
      maps: [{ id: "reef", regions: [{ id: "bay", entityId: "mill" }] }],
      entities: [{ id: "mill" }],
      placements: [],
    }),
  );
  expect(whatTableGets(view({ map: "reef" }), areaOnly, marks).blocked).toBeNull();
});

it("reads only a view that says how its card was opened", () => {
  const { by: _, ...bare } = view();
  for (const by of [null, { kind: "pin", x: 1, y: 2 }, { kind: "area", id: "bay" }]) {
    expect(readDmView({ ...bare, by })).toEqual({ ...bare, by });
  }
  for (const by of [undefined, "pin", { kind: "pin", x: 1 }, { kind: "area" }, { kind: "x" }]) {
    expect(readDmView({ ...bare, by })).toBeNull();
  }
  expect(readDmView({ by: null })).toBeNull();
});

it("has no ocean where the players have none", () => {
  const dry = readTableAtlas(
    JSON.stringify({ maps: [{ id: "isle" }], entities: [], placements: [] }),
  );
  expect(whatTableGets(view({ map: null, place: null }), dry, NONE).send).toBeNull();
});

it("knows nothing of what isn't an atlas", () => {
  for (const bad of [
    "{}",
    "null",
    "[]",
    '{"maps":[{}],"entities":[],"placements":[]}',
    '{"maps":[],"entities":[]}',
    "not json",
  ]) {
    expect(() => readTableAtlas(bad)).toThrow();
  }
});
