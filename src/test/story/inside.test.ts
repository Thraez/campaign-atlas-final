import { describe, expect, it } from "vitest";
import type { AtlasProject, Entity, MapDocument, MapPlacement } from "@/atlas/content/schema";
import { insideOf, insideOfRegion, isBelonging, noteOfMap, spotsOf } from "@/atlas/story/inside";

const entity = (id: string, type: string, more: Partial<Entity> = {}) =>
  ({ id, title: id, type, images: [], world: "w", ...more }) as unknown as Entity;
const map = (id: string, more: Partial<MapDocument> = {}) =>
  ({ id, worldId: "w", name: id, width: 100, height: 100, layers: [], ...more }) as MapDocument;
const pin = (entityId: string, mapId: string, x: number, y: number) =>
  ({ id: `${entityId}@${mapId}`, entityId, mapId, x, y }) as MapPlacement;
const box = (x: number, y: number, s: number): [number, number][] => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
];
const region = (id: string, points: [number, number][], entityId?: string) =>
  ({ id, mapId: "land", name: id, points, entityId, visibility: "player" }) as never;

const vale = entity("vale", "region");
const project = {
  entities: [
    vale,
    entity("arch", "monument", { images: ["a.png"] }),
    entity("stone", "monument"),
    entity("mill", "location"),
    entity("village", "village"),
    entity("anna", "npc"),
    entity("bert", "npc", { relationships: [{ entity: "vale", type: "lives in" }] as never }),
    entity("cleo", "npc", { relationships: [{ entity: "village", type: "lives_in" }] as never }),
    entity("dora", "npc", { relationships: [{ entity: "vale", type: "rivals_with" }] as never }),
    entity("far", "village"),
    entity("town", "city", { title: "Town" }),
    entity("festival", "event"),
    entity("eve", "npc", { inMapIds: ["town-map"] }),
  ],
  maps: [
    map("land", {
      regions: [
        region("vale-zone", box(0, 0, 50), "vale"),
        region("village-zone", box(10, 10, 5), "village"),
        region("far-zone", box(80, 80, 5), "far"),
        region("nameless", box(0, 0, 30)),
      ],
    }),
    map("town-map", {
      name: "Town",
      parent: "land",
      frame: { x: 20, y: 20, width: 10, height: 10, rotation: 0 },
    }),
    map("cellar", {
      parent: "town-map",
      frame: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
    }),
  ],
  placements: [
    pin("arch", "land", 5, 5),
    pin("stone", "land", 40, 40),
    pin("mill", "land", 90, 5),
    pin("anna", "cellar", 5, 5),
    pin("festival", "town-map", 5, 5),
  ],
} as unknown as AtlasProject;
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("what is inside a place (R-61)", () => {
  it("a region: its pins, nested regions, child maps at any depth, and who belongs there", () => {
    const i = insideOf(project, vale);
    expect(ids(i.monuments)).toEqual(["arch"]);
    // bert lives in the vale, cleo in a village in it, anna is two maps down.
    expect(ids(i.people)).toEqual(["anna", "bert", "cleo", "eve"]);
    // A monument with no picture is still a place.
    expect(ids(i.places)).toEqual(["stone", "village"]);
    expect(ids(i.others)).toEqual(["festival"]);
    expect(ids(i.maps)).toEqual(["cellar", "town-map"]);
  });

  it("a note with a map's name tells that map's story", () => {
    const town = project.entities.find((e) => e.id === "town")!;
    const i = insideOf(project, town);
    // eve has no pin: the DM filed her under this map.
    expect(ids(i.people)).toEqual(["anna", "eve"]);
    expect(ids(i.maps)).toEqual(["cellar"]);
    expect(noteOfMap(project, project.maps[1])?.id).toBe("town");
    expect(noteOfMap(project, project.maps[0])).toBeUndefined();
    // The same name in another world is another place.
    expect(insideOf(project, { ...town, world: "other" }).maps).toEqual([]);
  });

  it("a province is not inside the village at its middle", () => {
    const village = project.entities.find((e) => e.id === "village")!;
    expect(ids(insideOf(project, village).people)).toEqual(["cleo"]);
    expect(insideOf(project, village).places).toEqual([]);
  });

  it("a region with no note", () => {
    const land = project.maps[0];
    const i = insideOfRegion(project, land, land.regions![3]);
    expect(ids(i.monuments)).toEqual(["arch"]);
    expect(ids(i.people)).toEqual(["anna", "cleo", "eve"]);
  });

  it("a person holds nothing", () => {
    const i = insideOf(
      project,
      project.entities.find((e) => e.id === "anna")!,
    );
    expect([...i.people, ...i.places, ...i.monuments, ...i.maps]).toEqual([]);
  });

  it("a region's note with no pin is at the middle of its region; a pinned one at its pin", () => {
    const at = (id: string) =>
      spotsOf(project)
        .filter((p) => p.entityId === id)
        .map((p) => [p.mapId, p.x, p.y]);
    expect(at("vale")).toEqual([["land", 25, 25]]);
    expect(at("arch")).toEqual([["land", 5, 5]]);
    expect(at("bert")).toEqual([]);
  });

  it("knows which relationships mean being somewhere", () => {
    expect(["lives_in", "Lives in", "based-at"].every(isBelonging)).toBe(true);
    expect(isBelonging("rivals_with")).toBe(false);
  });
});
