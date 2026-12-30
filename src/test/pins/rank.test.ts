// @vitest-environment node
/** How big a pin is on the map (R-123): from its kind, whether it leads to a map, or what the DM picked. */
import { describe, expect, it } from "vitest";
import { PIN_PRESETS, type PinPresetId } from "@/atlas/pins/presets";
import { pinPriority, pinsToMaps, RANK_PRIORITY, rankOf, type Rank } from "@/atlas/pins/rank";
import { makeEntity, makeMap, makePlacement, makeProject } from "../helpers/makeProject";

const RANKS: Record<PinPresetId, [plain: Rank, leadsToMap: Rank]> = {
  capital: ["big", "big"],
  region: ["big", "big"],
  monument: ["big", "big"],
  player_base: ["big", "big"],
  settlement: ["medium", "big"],
  village: ["medium", "big"],
  port: ["medium", "big"],
  dungeon: ["medium", "big"],
  faction: ["medium", "big"],
  temple: ["medium", "big"],
  hazard: ["medium", "big"],
  mystery: ["medium", "big"],
  resonance_site: ["medium", "big"],
  event: ["medium", "big"],
  ruin: ["small", "medium"],
  cave: ["small", "medium"],
  npc: ["small", "medium"],
  shop: ["small", "medium"],
  item: ["small", "medium"],
  custom: ["small", "medium"],
};

describe("a pin's rank", () => {
  it.each(Object.keys(PIN_PRESETS) as PinPresetId[])("of a %s, one step up to a map", (preset) => {
    const of = (leads: boolean) => rankOf(pinPriority(undefined, { preset }, leads));
    expect([of(false), of(true)]).toEqual(RANKS[preset]);
  });

  it("comes from the note's kind, and what the DM picked wins, also when it leads to a map", () => {
    expect(pinPriority("village", undefined, false)).toBe(PIN_PRESETS.village.priority);
    for (const leads of [false, true]) {
      expect(pinPriority("capital", { priority: 0 }, leads)).toBe(0);
      expect(pinPriority("village", { priority: 5 }, leads)).toBe(5);
    }
  });

  it("has a number of its own that reads back as it", () => {
    for (const rank of ["big", "medium", "small"] as const)
      expect(rankOf(RANK_PRIORITY[rank])).toBe(rank);
  });
});

describe("a pin that leads to a map", () => {
  const vale = makeEntity({ id: "vale-note", title: "The Vale" });
  const inn = makeEntity({ id: "inn", title: "The Inn" });
  const project = makeProject({
    maps: [makeMap({ id: "land", name: "Land" }), makeMap({ id: "vale", name: "The Vale" })],
    entities: [vale, inn],
  });
  const leads = pinsToMaps(project);
  const pin = (entityId: string, mapId: string, opensMapId?: string) =>
    makePlacement({ entityId, mapId, opensMapId });

  it("opens one, or its note is the map's own", () => {
    expect(leads(pin("inn", "land", "vale"))).toBe(true);
    expect(leads(pin("vale-note", "land"))).toBe(true);
    expect(leads(pin("inn", "land"))).toBe(false);
  });

  it("not to a map this player doesn't have, nor to the one it is on", () => {
    expect(leads(pin("inn", "land", "secret-lair"))).toBe(false);
    expect(leads(pin("vale-note", "vale"))).toBe(false);
  });
});
