import { afterEach, describe, expect, it, vi } from "vitest";
import { campaignChanges, type PlayerAtlas } from "@/atlas/publish/campaignChanges";
import { runReported, type ScanMessage } from "../../../scripts/atlas/scanReport";
import { buildEntitySecrets } from "../../../scripts/atlas/buildSecrets";
import type { ScanTask } from "../../../scripts/atlas/scanRegistry";

const before: PlayerAtlas = {
  entities: [
    { id: "inn", title: "The Inn", bodyHtml: "a", backlinks: [] },
    { id: "gone", title: "Gone" },
  ],
  maps: [
    {
      id: "m",
      name: "Mapland",
      layers: [{ src: "1.fog.png" }],
      regions: [{ id: "r", name: "Fen" }],
    },
  ],
  placements: [
    { id: "x", mapId: "m", entityId: "inn", x: 1, y: 1 },
    { id: "y", mapId: "m", entityId: "inn", x: 9, y: 9 },
  ],
};

describe("what changes for a campaign's players", () => {
  it("is nothing for the same build, and all of it for a new campaign", () => {
    expect(campaignChanges(before, structuredClone(before))).toEqual([]);
    const all = campaignChanges(null, before);
    expect(all.every((c) => c.how === "new")).toBe(true);
    expect(all.map((c) => c.what)).toEqual(["map", "area", "pin", "pin", "note", "note"]);
  });

  it("names a reveal, a reshaped area, a moved pin and a changed, new or lost note", () => {
    const after = structuredClone(before);
    after.maps![0].layers = [{ src: "2.fog.png" }];
    after.maps![0].regions = [{ id: "r", name: "Fen", points: [[0, 0]] }];
    after.placements![1].x = 8;
    after.entities = [
      { id: "inn", title: "The Inn", bodyHtml: "b", backlinks: [] },
      { id: "well", title: "The Well" },
    ];
    expect(campaignChanges(before, after)).toEqual([
      { what: "map", how: "changed", name: "Mapland" },
      { what: "area", how: "changed", name: "Fen", on: "Mapland" },
      { what: "pin", how: "changed", name: "The Inn", on: "Mapland" },
      { what: "note", how: "gone", name: "Gone" },
      { what: "note", how: "changed", name: "The Inn" },
      { what: "note", how: "new", name: "The Well" },
    ]);
  });

  it("doesn't call a map changed because its picture got a small copy (R-91)", () => {
    const after = structuredClone(before);
    after.maps![0].layers = [{ src: "1.fog.png", small: "3.fog.png" }];
    expect(campaignChanges(before, after)).toEqual([]);
  });

  it("doesn't call the ocean changed because a blended map gave it another sea (R-122)", () => {
    const tint = { src: "1.webp", x: 0, y: 0, width: 9, height: 9 };
    const sea = { width: 100, sea: "default", color: "#111111", tint };
    const auto: PlayerAtlas = { ...before, ocean: { ...sea, colorFromMaps: true } };
    const after = structuredClone(auto);
    after.maps![0].layers = [{ src: "2.fog.png" }];
    after.ocean = { ...after.ocean, color: "#222222", tint: { ...tint, src: "2.webp" } };
    expect(campaignChanges(auto, after)).toEqual([
      { what: "map", how: "changed", name: "Mapland" },
    ]);
    // Nor because its first blended map did, or its last one is gone.
    const none: PlayerAtlas = { ...before, ocean: { width: 100, sea: "default" } };
    expect(campaignChanges(none, auto)).toEqual([]);
    // A colour the DM chose is a change, also when it is the maps' own.
    const ocean = [{ what: "ocean", how: "changed", name: "size and water" }];
    const chosen: PlayerAtlas = { ...before, ocean: sea };
    expect(campaignChanges(auto, chosen)).toEqual(ocean);
    expect(campaignChanges(chosen, { ...before, ocean: { ...sea, color: "#333333" } })).toEqual(ocean); // prettier-ignore
  });

  it("names the settings around the maps: campaign, world, calendar and ocean", () => {
    const v2: PlayerAtlas = {
      ...structuredClone(before),
      campaign: { id: "c", name: "Red Tide" },
      worlds: [
        { id: "w", name: "Varn", defaultMapId: "m", assetCredits: { "1.png": { text: "Ann" } } },
        { id: "x", name: "Osk", defaultMapId: "o", calendar: { months: [{ name: "Ebb" }] } },
      ],
      calendar: { months: [{ name: "Ebb" }] },
      ocean: { width: 100, sea: { color: "#111" }, onOcean: [{ map: "m", x: 1 }] },
    };
    expect(campaignChanges(v2, structuredClone(v2))).toEqual([]);
    const after = structuredClone(v2);
    after.campaign!.name = "Blue Tide";
    after.worlds![1].name = "Oskland";
    after.worlds![1].calendar = { months: [{ name: "Flood" }] };
    after.ocean!.width = 200;
    // Another first map, or a picture whose fog and so its file name changed, is no new setting.
    after.worlds![0].defaultMapId = "n";
    after.worlds![0].assetCredits = { "2.png": { text: "Ann" } };
    expect(campaignChanges(v2, after)).toEqual([
      { what: "campaign", how: "changed", name: "Blue Tide" },
      { what: "world", how: "changed", name: "Oskland" },
      { what: "calendar", how: "changed", name: "Oskland" },
      { what: "ocean", how: "changed", name: "size and water" },
    ]);
    // With one world the build writes its calendar beside the worlds.
    const one = { worlds: [{ id: "w", name: "Varn" }], calendar: { months: [{ name: "Ebb" }] } };
    expect(campaignChanges(one, { ...one, calendar: { months: [] } })).toEqual([
      { what: "calendar", how: "changed", name: "Varn" },
    ]);
  });

  it("names the ocean's sound as a sound, not as a change of the water (R-123)", () => {
    const sea = { width: 100, sea: "default" };
    const heard = (src: string): PlayerAtlas => ({
      ...before,
      ocean: { ...sea, sound: { bed: { src: `atlas/assets/audio/${src}` } } },
    });
    const silent: PlayerAtlas = { ...before, ocean: sea };
    const change = (how: string) => [{ what: "sound", how, name: "the ocean" }];
    expect(campaignChanges(silent, heard("a.ogg"))).toEqual(change("new"));
    expect(campaignChanges(heard("a.ogg"), heard("b.ogg"))).toEqual(change("changed"));
    expect(campaignChanges(heard("a.ogg"), silent)).toEqual(change("gone"));
  });

  it("names a sound by its own name, its area or its file, not by the map alone", () => {
    const after = structuredClone(before);
    const bed = (src: string) => ({ src: `atlas/assets/audio/${src}` });
    after.maps![0].soundscape = {
      areas: [
        { id: "a", regionId: "r", bed: bed("reeds.ogg") },
        { id: "b", name: "The mill", bed: bed("mill.ogg") },
        { id: "c", bed: bed("tide.ogg") },
      ],
    };
    const [area] = after.maps![0].regions as { name: string }[];
    expect(campaignChanges(before, after)).toEqual(
      [area.name, "The mill", "tide.ogg"].map((name) => ({ what: "sound", how: "new", name, on: "Mapland" })), // prettier-ignore
    );
  });

  it("doesn't blame a note for a link to it", () => {
    const after = structuredClone(before);
    after.entities![0].backlinks = [{ id: "well" }];
    expect(campaignChanges(before, after)).toEqual([]);
  });

  it("doesn't call a secret changed because it was locked again", async () => {
    const at = async (reveal: string): Promise<PlayerAtlas> => {
      const specs = [
        { id: "s", password: "pw", reveal, teaser: "Knock" },
        { id: "c", for: "Gilda", reveal: "For Gilda" },
      ];
      const { secrets } = await buildEntitySecrets("inn", specs, new Map([["Gilda", "key"]]));
      return { entities: [{ id: "inn", title: "The Inn", secrets }] };
    };
    const was = await at("The cellar is open.");
    expect(campaignChanges(was, await at("The cellar is open."))).toEqual([]);
    expect(campaignChanges(was, await at("The cellar is shut now."))).toEqual([
      { what: "note", how: "changed", name: "The Inn" },
    ]);
  });

  it("names a changed calendar, ocean, world and campaign", () => {
    const at = (n: string): PlayerAtlas => ({
      calendar: { name: "Reckoning", epochName: n },
      ocean: { sea: n, onOcean: [] },
      worlds: [{ id: "w", name: "Vale", credits: n }],
      campaign: { id: "a", name: n },
    });
    expect(campaignChanges(at("1"), at("1"))).toEqual([]);
    expect(campaignChanges(at("1"), at("2"))).toEqual([
      { what: "campaign", how: "changed", name: "2" },
      { what: "world", how: "changed", name: "Vale" },
      { what: "calendar", how: "changed", name: "Vale" },
      { what: "ocean", how: "changed", name: "size and water" },
    ]);
  });
});

describe("scans that report", () => {
  afterEach(() => vi.restoreAllMocks());
  it("tells each scan's own lines, and fails when one fails or throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const task = (label: string, run: () => Promise<number>) =>
      ({ label, scan: "check-fog-safety", requires: [], run }) as unknown as ScanTask;
    const told: ScanMessage[] = [];
    const code = await runReported(
      [
        task("a", async () => 0),
        task("b", async () => (console.error("  leak"), 13)),
        task("c", async () => {
          throw new Error("boom");
        }),
      ],
      async (m) => void told.push(m),
    );
    expect(code).toBe(1);
    expect(told[0]).toEqual({ type: "scans", total: 3 });
    expect(told.slice(1)).toMatchObject([
      { report: { label: "a", code: 0, lines: [] } },
      { report: { label: "b", code: 13, lines: ["  leak"] } },
      { report: { label: "c", code: -1, lines: ["boom"] } },
    ]);
  });
});
