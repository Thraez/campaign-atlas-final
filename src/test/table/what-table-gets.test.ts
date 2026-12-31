/** R-123, part 5: only what the version on the table holds goes there. */
import { expect, it } from "vitest";
import { readTableAtlas, whatTableGets } from "../../../scripts/atlas/table/whatTableGets";
import type { TableView } from "@/atlas/table/messages";

const atlas = readTableAtlas(
  JSON.stringify({ ocean: { width: 1 }, maps: [{ id: "isle" }], entities: [{ id: "mill" }] }),
);
const view = (over: Partial<TableView> = {}): TableView => ({
  map: "isle",
  center: [1, 2],
  span: [3, 4],
  place: "mill",
  ...over,
});

it("sends a map and a note the players have, and the ocean", () => {
  expect(whatTableGets(view(), atlas)).toEqual({ send: view(), blocked: null });
  const sea = view({ map: null, place: null });
  expect(whatTableGets(sea, atlas)).toEqual({ send: sea, blocked: null });
});

it("sends nothing at all of a map they don't: hidden, another campaign's or unknown", () => {
  for (const map of ["thornhold", "of-another-campaign", ""]) {
    expect(whatTableGets(view({ map }), atlas)).toEqual({
      send: null,
      blocked: { kind: "map", id: map },
    });
  }
});

it("leaves a hidden note out, and still goes where the DM looks", () => {
  expect(whatTableGets(view({ place: "traitor" }), atlas)).toEqual({
    send: view({ place: null }),
    blocked: { kind: "note", id: "traitor" },
  });
});

it("has no ocean where the players have none", () => {
  const dry = readTableAtlas(JSON.stringify({ maps: [{ id: "isle" }], entities: [] }));
  expect(whatTableGets(view({ map: null, place: null }), dry).send).toBeNull();
});

it("knows nothing of what isn't an atlas", () => {
  for (const bad of ["{}", "null", "[]", '{"maps":[{}],"entities":[]}', "not json"]) {
    expect(() => readTableAtlas(bad)).toThrow();
  }
});
