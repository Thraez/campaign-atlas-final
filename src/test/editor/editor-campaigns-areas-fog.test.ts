// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { checkSourceSet, checkSourceTexts, type SourceSet } from "@/atlas/content/v2SourceSet";
import { areaContents } from "@/editor/model/areas";
import * as c from "@/editor/model/commands";
import { stillFound } from "@/editor/model/stillFound";
import { newlyShown } from "@/editor/model/newlyShown";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { editorNote } from "@/test/helpers/editorNote";

const PATHS = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];
const NOTE_IDS = ["saltmeadow", "the-lantern-arch", "oskmark", "haskel-thimbleby"];
const NOTES = [...NOTE_IDS, "mossbeck-well", "marra-quillon", "gilda-moth"].map((id) =>
  editorNote({ id }),
);

let set: SourceSet;
beforeEach(() => {
  const r = checkSourceTexts(
    new Map(PATHS.map((p) => [p, fs.readFileSync(path.join("content-next", p), "utf8")])),
  );
  if (r.ok === false) throw new Error(r.issues[0].message);
  set = r.set;
});
/** Run a command, and check the build would take the result. */
const run = (s: SourceSet, command: c.Command): SourceSet => {
  const next = command(s);
  const check = checkSourceSet(next);
  if (check.ok === false) throw new Error(check.issues[0].message);
  return next;
};
/** Everything a campaign's players get, by the build's own resolver. */
const sees = (s: SourceSet, campaign: string) => {
  const v = campaignVerdicts(s, NOTES, campaign);
  return c
    .allMaps(s)
    .flatMap(({ map: m }) => [
      ...(v.map(m.id) ? [] : [m.id]),
      ...(m.pins ?? []).flatMap((p, i) => (v.pin(m.id, i) ? [] : [`${m.id} pin ${p.note}`])),
      ...(m.regions ?? []).flatMap((r) => (v.region(m.id, r.id) ? [] : [`${m.id} area ${r.id}`])),
      ...(m.routes ?? []).flatMap((r) => (v.route(m.id, r.id) ? [] : [`${m.id} route ${r.id}`])),
      ...(m.sound ?? []).flatMap((s) => (v.sound(m.id, s.id) ? [] : [`${m.id} sound ${s.id}`])),
    ]);
};
const shows = (before: SourceSet, now: SourceSet, campaign: string) =>
  newlyShown(
    new Map(NOTES.map((n) => [n.id, n])),
    { set: before, verdicts: campaignVerdicts(before, NOTES, campaign) },
    { set: now, verdicts: campaignVerdicts(now, NOTES, campaign) },
  );
const findAll = (s: SourceSet, campaign: string) =>
  c.allMaps(s).reduce((now, { map }) => run(now, c.setMapState(campaign, map.id, "open")), s);

describe("campaigns", () => {
  it("one that starts hidden sees nothing, even once it has found every map", () => {
    const before = [sees(set, "main"), sees(set, "sandbox")];
    const next = run(set, c.addCampaign("new", " Red Tide ", null));
    expect(next.campaigns.get("new")).toEqual({
      id: "new",
      name: "Red Tide",
      notes: "hidden",
      maps: {},
    });
    expect(sees(next, "new")).toEqual([]);
    expect(sees(findAll(next, "new"), "new")).toEqual([]);
    expect([sees(next, "main"), sees(next, "sandbox")]).toEqual(before);
  });

  it.each(["main", "sandbox"])("a copy of %s sees exactly what it sees", (from) => {
    const before = [sees(set, "main"), sees(set, "sandbox")];
    const next = run(set, c.addCampaign("copy", "Copy", from));
    expect(sees(next, "copy")).toEqual(sees(set, from));
    expect(sees(next, "copy").length).toBeGreaterThan(3);
    expect([sees(next, "main"), sees(next, "sandbox")]).toEqual(before);
    // From here on they are apart.
    const apart = run(next, c.setMapState("copy", "oskmark", "unknown"));
    expect(sees(apart, from)).toEqual(sees(set, from));
  });

  it("deleting one leaves no mention of it, and the others see what they saw", () => {
    const next = run(set, c.deleteCampaign("sandbox"));
    expect(JSON.stringify([next.atlas, ...next.worlds.values()])).not.toContain("sandbox");
    expect(sees(next, "main")).toEqual(sees(set, "main"));
    expect(() => c.deleteCampaign("main")(next)).toThrow("Keep at least one");
  });

  it("keeps what only the deleted one saw hidden from a later campaign", () => {
    const only = run(set, c.setVisibility({ kind: "map", mapId: "tallowford" }, "main", "dm"));
    const next = run(run(only, c.deleteCampaign("sandbox")), c.addCampaign("x", "X", "main"));
    expect(sees(next, "x")).not.toContain("tallowford");
  });

  it("picks an id that can be a file on every system", () => {
    expect(c.newCampaignId(set, "Con")).toBe("con-2");
    expect(c.newCampaignId(set, "Main")).toBe("main-2");
    expect(() => c.addCampaign("y", "  ", null)(set)).toThrow("name");
  });
});

describe("areas", () => {
  const WHOLE: Point[] = [
    [0, 0],
    [600, 0],
    [600, 400],
    [0, 400],
  ];
  const osk = (s: SourceSet) => c.findMap(s, "oskmark")!.map;

  it("lists the maps further in that the build then hides, and the publish check's words for them", () => {
    // Brindlecross is 80..180 of Oskmark: a gate goes past its right edge, a loft stays inside.
    const inTown = (id: string, x: number): MapV2 => ({
      ...c.findMap(set, "brindlecross")!.map,
      id,
      name: id,
      parent: "brindlecross",
      frame: { x, y: 100, width: 100, height: 75, rotation: 0 },
      pins: [],
    });
    const open = [
      (s: SourceSet) =>
        c.withWorld(s, "quessaly", (w) => ({
          ...w,
          maps: [...w.maps, inTown("gate", 380), inTown("loft", 10)],
        })),
      c.setMapState("main", "gate", "open"),
      c.setMapState("main", "loft", "open"),
    ].reduce(run, set);
    const area: Point[] = [[185, 60], [198, 60], [198, 130], [185, 130]]; // prettier-ignore
    const next = run(open, c.addRegion("oskmark", "moat", "Moat", area, new Set(["main"])));
    const all = c.allMaps(next).map((m) => m.map);
    expect(areaContents(osk(next), all, { id: "moat", points: area }).maps).toEqual(["gate"]);
    const [was, is] = [open, next].map((s) => campaignVerdicts(s, NOTES, "main"));
    for (const m of all) expect(is.map(m.id) === was.map(m.id), m.id).toBe(m.id !== "gate");
    expect(is.map("gate")).toBe(
      "Part of it lies over Moat on Oskmark, an area hidden from this campaign. Move it off, or show that ground.",
    );
  });

  it("lists what lies on it on a map drawn round it, as the build then hides it", () => {
    const B = "brindlecross"; // 80..180 by 60..135 of Oskmark, four times as large itself
    const item = { visibility: "player" as const };
    const full = c.withMap(set, B, (m) => ({
      ...m,
      // Its one pin, Gilda Moth, is at Oskmark's (130, 97).
      pins: [...m.pins!, { note: "marra-quillon", x: 5, y: 5, ...item }],
      regions: [
        { id: "forge", name: "Forge", points: [[180, 130], [220, 130], [220, 170]], ...item }, // prettier-ignore
        { id: "green", name: "Green", points: [[5, 5], [40, 5], [40, 40]], ...item }, // prettier-ignore
        { id: "town", name: "Town", points: [[5, 5], [395, 5], [395, 295], [5, 295]], ...item }, // prettier-ignore
      ],
      routes: [
        { id: "main-street", name: "Main Street", waypoints: [[5, 150], [390, 150]], ...item }, // prettier-ignore
        { id: "wall-walk", name: "Wall Walk", waypoints: [[5, 5], [390, 5]], ...item }, // prettier-ignore
      ],
      sound: [
        { id: "hammers", regionId: "forge", bed: { src: "audio/reed-whisper.ogg" } },
        { id: "geese", regionId: "green", bed: { src: "audio/reed-whisper.ogg" } },
        {
          id: "bell",
          points: [[190, 140], [210, 140], [210, 160]], // prettier-ignore
          bed: { src: "audio/reed-whisper.ogg" },
          ...item,
        },
      ],
    }));
    const lair: Point[] = [[115, 80], [145, 80], [145, 115], [115, 115]]; // prettier-ignore
    const next = run(full, c.addRegion("oskmark", "lair", "The Lair", lair, new Set(["main"])));
    const all = c.allMaps(next).map((m) => m.map);
    const listed = areaContents(osk(next), all, { id: "lair", points: lair });
    expect(listed.maps).toEqual([]);
    expect(listed.further).toEqual([
      {
        map: B,
        pins: [0],
        routes: ["main-street"],
        regions: ["forge"],
        sounds: ["hammers", "bell"],
      },
    ]);
    const lost = sees(full, "main").filter((x) => !sees(next, "main").includes(x));
    expect(lost.filter((x) => x.startsWith(B)).sort()).toEqual(
      ["area forge", "pin gilda-moth", "route main-street", "sound bell", "sound hammers"].map(
        (x) => `${B} ${x}`,
      ),
    );
    const v = campaignVerdicts(next, NOTES, "main");
    const over = "lies over The Lair on Oskmark, an area hidden from this campaign.";
    expect(v.pin(B, 0)).toBe(`It ${over} Move it off, or show that ground.`);
    expect(v.region(B, "forge")).toBe(`Part of it ${over} Move it off, or show that ground.`);
    // Gilda is found by search only; Marra's other pin is still there.
    expect(stillFound(next, "oskmark", listed.pins, [v], listed.further)).toEqual(["gilda-moth"]);
  });

  it("the list of what an area hides is what the build then hides", () => {
    const area: Point[] = [
      [0, 0],
      [330, 0],
      [330, 400],
      [0, 400],
    ];
    const next = run(set, c.addRegion("oskmark", "valley", "Valley", area, new Set(["main"])));
    const children = c.allMaps(next).map((m) => m.map);
    const inside = areaContents(osk(next), children, { id: "valley", points: area });
    const before = campaignVerdicts(set, NOTES, "main");
    const after = campaignVerdicts(next, NOTES, "main");
    let hid = 0;
    const check = (listed: boolean, was: string | null, is: string | null) => {
      if (was) return;
      expect(!!is).toBe(listed);
      if (is) hid++;
    };
    osk(next).pins?.forEach((_, i) =>
      check(inside.pins.includes(i), before.pin("oskmark", i), after.pin("oskmark", i)),
    );
    for (const m of children.filter((x) => x.parent === "oskmark")) {
      check(inside.maps.includes(m.id), before.map(m.id), after.map(m.id));
    }
    for (const r of osk(set).regions ?? []) {
      check(
        inside.regions.includes(r.id),
        before.region("oskmark", r.id),
        after.region("oskmark", r.id),
      );
    }
    for (const s of osk(set).sound ?? []) {
      check(
        inside.sounds.includes(s.id),
        before.sound("oskmark", s.id),
        after.sound("oskmark", s.id),
      );
    }
    expect(hid).toBeGreaterThan(0);
    // Not ticked: the other campaign sees the area and what is in it.
    expect(sees(next, "sandbox").filter((x) => !x.endsWith("area valley"))).toEqual(
      sees(set, "sandbox"),
    );
  });

  it("hides from every campaign by default, later ones too", () => {
    const all = new Set(set.atlas.campaigns);
    const next = run(set, c.addRegion("oskmark", "v", "V", WHOLE, all));
    expect(osk(next).regions!.at(-1)!.visibility).toBe("dm");
  });

  it("refuses a shape that would hide nothing or everything by mistake", () => {
    const line: Point[] = [
      [0, 0],
      [5, 5],
      [10, 10],
    ];
    expect(() => c.addRegion("oskmark", "v", "V", line, new Set())(set)).toThrow("no area");
    expect(() => c.updateRegion("oskmark", "reedmere", { points: line })(set)).toThrow("no area");
  });

  it("refuses a shape folded back on itself: the build can't tell what it hides", () => {
    const folded: Point[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [100, 0],
    ];
    expect(() => c.addRegion("oskmark", "v", "V", folded, new Set())(set)).toThrow("no size");
  });

  it("an area under fog is not one that hides", () => {
    const area: Point[] = [
      [280, 0],
      [320, 0],
      [320, 400],
      [280, 400],
    ];
    const verdicts = (hidden: string[]) =>
      campaignVerdicts(
        run(set, c.addRegion("oskmark", "edge", "Edge", area, new Set(hidden))),
        NOTES,
        "sandbox",
      );
    expect(verdicts([]).region("oskmark", "edge")).toContain("fog");
    expect(verdicts([]).hides("oskmark", "edge")).toBe(false);
    expect(verdicts(["sandbox"]).hides("oskmark", "edge")).toBe(true);
  });

  it("says what deleting an area shows, and to whom", () => {
    const hidden = run(set, c.addRegion("oskmark", "v", "V", WHOLE, new Set(["main"])));
    const shown = run(hidden, c.deleteRegion("oskmark", "v"));
    expect(shows(hidden, shown, "main").length).toBeGreaterThan(2);
    expect(shows(hidden, shown, "sandbox")).toEqual([]);
  });

  it("says what any other edit shows as a side effect, and not what the DM set", () => {
    const after = (command: c.Command, from = set) => shows(from, run(from, command), "main");
    // Out of the-murkwater: by moving the pin, or by moving the area's edge.
    const well = osk(set).pins!.findIndex((p) => p.note === "mossbeck-well");
    expect(after(c.movePin("oskmark", well, [400, 30]))).toEqual(["mossbeck-well"]);
    const away: Point[] = [
      [500, 10],
      [510, 10],
      [510, 20],
    ];
    const revealed = [
      "mossbeck-well",
      "Mirefold",
      "Eel Path",
      "Ferryman's Cut",
      "Sunken Bell",
      "Frog Chorus",
    ];
    const murk = c.updateRegion("oskmark", "the-murkwater", { points: away });
    expect(after(murk).sort()).toEqual([...revealed].sort());
    // Setting the area itself to be seen names what it hid, not the area.
    const at = { kind: "region", mapId: "oskmark", regionId: "the-murkwater" } as const;
    expect(after(c.setVisibility(at, "main", "player")).sort()).toEqual([...revealed].sort());
    // A map whose frame leaves the hidden area, without the map inside it.
    const frame = { x: 400, y: 20, width: 60, height: 45, rotation: 0 };
    expect(after(c.setFrame("mirefold", frame))).toEqual(["Mirefold"]);
    // What the DM shows on purpose needs no telling.
    const hidden = run(set, c.setVisibility({ kind: "map", mapId: "tallowford" }, "main", "dm"));
    const show = c.setVisibility({ kind: "map", mapId: "tallowford" }, "main", "player");
    expect(after(show, hidden)).toEqual([]);
  });

  it("tells when a name would stop the build, and ids aren't made from names", () => {
    expect(c.newRegionId(set)).toMatch(/^area-\d+$/);
    const add = (name: string) =>
      campaignVerdicts(
        run(set, c.addRegion("oskmark", c.newRegionId(set), name, WHOLE, new Set(["main"]))),
        NOTES,
        "main",
      ).clashes(c.newRegionId(set));
    expect(add("Saltmeadow")).toEqual(["Saltmeadow"]);
    expect(add("The quiet valley")).toEqual([]);
  });

  it("links and unlinks a note, and deletes an area a sound follows", () => {
    let next = run(set, c.updateRegion("oskmark", "reedmere", { entityId: "saltmeadow" }));
    expect(osk(next).regions![0].entityId).toBe("saltmeadow");
    next = run(next, c.updateRegion("oskmark", "reedmere", { entityId: undefined }));
    expect(osk(next).regions![0]).not.toHaveProperty("entityId");
    const { world, map, sound } = c
      .allMaps(set)
      .flatMap((m) => (m.map.sound ?? []).map((sound) => ({ ...m, sound })))
      .find((x) => x.sound.regionId)!;
    next = run(set, c.deleteRegion(map.id, sound.regionId!));
    const kept = c.findMap(next, map.id)!.map.sound!.find((s) => s.id === sound.id)!;
    expect(kept).toMatchObject({ visibility: "dm" });
    expect(kept.points).toEqual(map.regions!.find((r) => r.id === sound.regionId)!.points);
    expect(kept).not.toHaveProperty("regionId");
    expect(world).toBeTruthy();
  });
});

describe("fog", () => {
  const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];

  it("reveals for one campaign what was under fog, and covers it again", () => {
    const east = box(290, 0, 600, 400);
    const hidden = sees(set, "sandbox");
    const shown = run(set, c.paintFog("sandbox", "oskmark", [east], "reveal"));
    expect(sees(shown, "sandbox").length).toBeGreaterThan(hidden.length);
    const again = run(shown, c.paintFog("sandbox", "oskmark", [box(300, 0, 600, 400)], "cover"));
    expect(sees(again, "sandbox")).toEqual(hidden);
    expect(again.campaigns.get("sandbox")!.maps.oskmark.featherPx).toBe(8);
    expect(again.campaigns.get("main")).toBe(set.campaigns.get("main"));
  });

  it("only paints on a map with fog on it", () => {
    expect(() => c.paintFog("main", "oskmark", [box(0, 0, 9, 9)], "cover")(set)).toThrow("no fog");
    const next = run(set, c.setMapState("main", "oskmark", "fogged"));
    expect(sees(next, "main").filter((x) => x.startsWith("oskmark pin"))).toEqual([]);
    run(next, c.setFogEdge("main", "oskmark", 0));
  });
});
