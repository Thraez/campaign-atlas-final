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
      { what: "ocean", how: "changed", name: "size and look" },
      { what: "calendar", how: "changed", name: "Reckoning" },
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
