import { describe, expect, it } from "vitest";
import type { AtlasProject } from "@/atlas/content/schema";
import { mapEntries } from "@/atlas/search/mapEntries";
import { mapTrail, whereIs } from "@/atlas/story/whereIs";

const project = {
  maps: [
    { id: "land", name: "Land" },
    { id: "vale", name: "Vale", parent: "land" },
    { id: "town", name: "Town", parent: "vale" },
    { id: "cellar", name: "Cellar", parent: "town" },
    // Its parent does not ship: nothing may say there is one.
    { id: "camp", name: "Camp", parent: "hidden-land" },
    { id: "a", name: "A", parent: "b" },
    { id: "b", name: "B", parent: "a" },
  ],
  placements: [
    { id: "p1", entityId: "anna", mapId: "town", x: 1, y: 1 },
    { id: "p2", entityId: "town-note", mapId: "vale", x: 1, y: 1 },
    { id: "p3", entityId: "scout", mapId: "camp", x: 1, y: 1 },
    { id: "p4", entityId: "ghost", mapId: "hidden-land", x: 1, y: 1 },
  ],
  entities: [
    { id: "anna", title: "Anna" },
    { id: "town-note", title: "Town" },
    { id: "bert", title: "Bert", relationships: [{ entity: "town-note", type: "lives_in" }] },
    { id: "cleo", title: "Cleo", inMapIds: ["hidden-land", "cellar"] },
    { id: "dora", title: "Dora", inMapIds: ["hidden-land"] },
    { id: "eve", title: "Eve", relationships: [{ entity: "secret-inn", type: "lives_in" }] },
    { id: "scout", title: "Scout" },
    { id: "ghost", title: "Ghost" },
    { id: "filed", title: "Filed", inMapIds: ["cellar"] },
  ],
} as unknown as AtlasProject;
const where = (id: string) => whereIs(project, { id });

describe("whereIs", () => {
  it("names the map of the pin and the one around it", () => {
    expect(where("anna")).toBe("Town, Vale");
  });
  it("falls back to where someone lives, then to the map they are filed under", () => {
    expect(where("bert")).toBe("Town, Vale");
    expect(where("cleo")).toBe("Cellar, Town");
  });
  it("says nothing about a map or a place that does not ship", () => {
    expect(where("dora")).toBeNull();
    expect(where("eve")).toBeNull();
    expect(where("ghost")).toBeNull();
    expect(where("scout")).toBe("Camp");
  });
  it("a loop of parents ends", () => {
    expect(mapTrail(project, "a")).toEqual(["A", "B"]);
  });
});

describe("mapEntries", () => {
  it("lists only maps that can be opened, with the maps around them", () => {
    const rows = mapEntries(project, (id) => ["land", "vale", "town", "camp"].includes(id), "vale");
    expect(rows.map((r) => [r.mapId, r.where, r.onThisMap])).toEqual([
      ["land", null, false],
      ["vale", "Land", false],
      ["town", "Vale, Land", true],
      ["camp", null, false],
    ]);
    expect(JSON.stringify(rows)).not.toContain("hidden");
  });
});
