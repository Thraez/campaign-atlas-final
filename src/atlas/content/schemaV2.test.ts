import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import {
  validateAtlasFileV2,
  validateCampaignFileV2,
  validateWorldFileV2,
  type SchemaV2Error,
  type SchemaV2Result,
} from "./schemaV2";

// docs/rebuild-2026-11/plan.md section 4's sketch, adapted: polygons
// filled in, maps given a name and size, layers given ids, and v1's field
// names (`unitLabel`, `points`, `entityId`, `bed`) in place of the sketch's.

const atlasSample = () => ({
  schemaVersion: 2,
  ocean: { width: 400000, height: 300000, sea: "default" },
  worlds: ["astrath-deeprealm"],
  campaigns: ["main", "sandbox"],
  onOcean: [{ map: "varn", x: 0, y: 0, scale: 1, rotation: 0 }],
});

const triangle = () => [
  [0, 0],
  [100, 0],
  [100, 100],
];

const worldSample = () => ({
  schemaVersion: 2,
  world: { id: "astrath-deeprealm", name: "Astrath Deeprealm" },
  calendar: { name: "Reckoning", months: [{ name: "Thaw", days: 30 }] },
  credits: { badges: true, page: false },
  assetCredits: { "images/varn.png": { credit: "Map by Isak", enabled: true } },
  import: { folders: { npc: "people" }, defaultFolder: "notes" },
  water: { enabled: true, intensity: 0.35 },
  maps: [
    {
      id: "varn",
      name: "Varn",
      width: 16000,
      height: 12000,
      visibility: { main: "player", sandbox: "rumor" } as Record<string, unknown>,
      layers: [{ id: "base", src: "images/varn.png", x: 0, y: 0, width: 16000, height: 12000 }],
      scale: { unitsPerPixel: 0.5, unitLabel: "mi" },
      zoom: { min: -4, max: 2 },
    },
    {
      id: "saltmere",
      name: "Saltmere",
      width: 800,
      height: 600,
      visibility: { main: "player" },
      layers: [{ id: "base", src: "images/saltmere.png", x: 0, y: 0, width: 800, height: 600 }],
      scale: { unitsPerPixel: 0.01, unitLabel: "mi" },
      zoom: { min: -2, max: 3 },
      parent: "varn" as unknown,
      frame: { x: 3100, y: 2200, width: 400, height: 300, rotation: 12 },
      enterZoom: 1,
      regions: [
        {
          id: "salt-marsh",
          name: "Salt Marsh",
          points: triangle(),
          visibility: "dm",
          entityId: "salt-marsh",
        } as Record<string, unknown>,
      ],
      routes: [
        {
          id: "coast-road",
          name: "Coast Road",
          waypoints: [[0, 0], { entityId: "harbour-master" }] as unknown[],
          speed: 24,
          visibility: { main: "player" },
        },
      ],
      pins: [
        { note: "harbour-master", x: 120, y: 340, visibility: { main: "player" } as Record<string, unknown> },
      ],
      sound: [
        {
          id: "gulls",
          points: triangle(),
          visibility: { main: "player" },
          bed: { src: "atlas/assets/audio/gulls.ogg" },
        } as Record<string, unknown>,
      ],
    } as Record<string, unknown> & { frame: Record<string, number> },
  ],
  notes: {
    "harbour-master": {
      visibility: { main: "player", sandbox: "dm" },
      basedOn: "player",
      belongsTo: ["saltmere"],
    } as Record<string, unknown>,
  } as Record<string, unknown>,
});

type WorldSample = ReturnType<typeof worldSample>;
type ChildMap = Record<string, unknown> & { frame: Record<string, number> };
const child = (s: WorldSample) => s.maps[1] as ChildMap;
const firstOf = (s: WorldSample, key: "regions" | "pins" | "sound") =>
  (child(s)[key] as Record<string, unknown>[])[0];

const campaignSample = () => ({
  id: "main",
  name: "Main campaign",
  notes: "vault" as unknown,
  maps: {
    varn: {
      state: "fogged",
      reveals: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
      ] as unknown[][],
      conceals: [],
      featherPx: 24,
    },
    saltmere: { state: "open" },
  } as Record<string, Record<string, unknown>>,
});

function errorsOf<T>(result: SchemaV2Result<T>): SchemaV2Error[] {
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.errors;
}

function paths<T>(result: SchemaV2Result<T>): string[] {
  return errorsOf(result).map((e) => e.path);
}

describe("validateAtlasFileV2", () => {
  it("accepts the plan's sample and returns it typed", () => {
    const sample = atlasSample();
    expect(validateAtlasFileV2(sample)).toEqual({ ok: true, value: sample });
  });

  it("names a missing required field", () => {
    const { ocean: _ocean, ...noOcean } = atlasSample();
    expect(paths(validateAtlasFileV2(noOcean))).toEqual(["ocean"]);
    const noSea = { ...atlasSample(), ocean: { width: 1, height: 1 } };
    expect(paths(validateAtlasFileV2(noSea))).toEqual(["ocean.sea"]);
  });

  it("rejects a schemaVersion other than 2", () => {
    expect(paths(validateAtlasFileV2({ ...atlasSample(), schemaVersion: 1 }))).toEqual(["schemaVersion"]);
  });

  it("names the bad onOcean entry", () => {
    const sample = atlasSample();
    sample.onOcean.push({ map: "x", x: 0, y: 0, scale: 0, rotation: 0 });
    expect(paths(validateAtlasFileV2(sample))).toEqual(["onOcean[1].scale"]);
  });

  it("reports unknown fields, at the root and inside entries", () => {
    const sample = { ...atlasSample(), campaign: ["main"] } as Record<string, unknown>;
    (sample.onOcean as Record<string, unknown>[])[0].zoom = 1;
    expect(paths(validateAtlasFileV2(sample))).toEqual(["campaign", "onOcean[0].zoom"]);
  });

  it("takes the look of the sea (R-122), and names a setting out of its limits", () => {
    const sea = (more: object) => ({
      ...atlasSample(),
      ocean: { ...atlasSample().ocean, ...more },
    });
    const all = sea({ color: "#1a2B3c", reach: 0, texture: 1 });
    expect(validateAtlasFileV2(all)).toEqual({ ok: true, value: all });
    expect(validateAtlasFileV2(sea({ color: "auto" })).ok).toBe(true);
    expect(errorsOf(validateAtlasFileV2(sea({ color: "blue", reach: 1.5, texture: -1 })))).toEqual([
      { path: "ocean.color", message: 'must be auto or a colour like "#18313f", got "blue"' },
      { path: "ocean.reach", message: "must be from 0 to 1, got 1.5" },
      { path: "ocean.texture", message: "must be from 0 to 1, got -1" },
    ]);
  });

  it("takes a sound for the ocean (R-123), and names what is wrong with one", () => {
    const heard = (sound: unknown) => ({
      ...atlasSample(),
      ocean: { ...atlasSample().ocean, sound },
    });
    const bed = { src: "audio/sea.ogg", srcFallback: "audio/sea.m4a", gain: 0.5 };
    // A missing visibility stays missing: the resolver makes it dm.
    for (const good of [
      { world: "astrath-deeprealm", visibility: { main: "player" }, bed },
      { world: "astrath-deeprealm", bed: { src: "audio/sea.ogg" } },
    ]) {
      expect(validateAtlasFileV2(heard(good))).toEqual({ ok: true, value: heard(good) });
    }
    expect(paths(validateAtlasFileV2(heard({ bed: { src: "" }, name: "Hum" })))).toEqual([
      "ocean.sound.name",
      "ocean.sound.world",
      "ocean.sound.bed.src",
    ]);
    expect(paths(validateAtlasFileV2(heard("audio/sea.ogg")))).toEqual(["ocean.sound"]);
  });

  it("rejects a non-mapping file", () => {
    expect(paths(validateAtlasFileV2(["schemaVersion", 2]))).toEqual(["(root)"]);
  });
});

describe("validateWorldFileV2", () => {
  it("accepts the plan's sample and returns it typed", () => {
    const sample = worldSample();
    expect(validateWorldFileV2(sample)).toEqual({ ok: true, value: sample });
  });

  it("keeps every field of the real world's maps (content/astrath-deeprealm)", () => {
    const file = path.resolve(__dirname, "../../../content/astrath-deeprealm/_atlas/world.yaml");
    const world = yaml.load(fs.readFileSync(file, "utf8")) as { maps: unknown[]; import?: unknown };
    expect(world.maps.length).toBeGreaterThan(1);
    expect(world.import, "import").toBeDefined();
    const result = validateWorldFileV2(structuredClone(world));
    // On failure this shows every validator error with its path.
    expect(result.ok ? [] : result.errors.map((e) => `${e.path}: ${e.message}`)).toEqual([]);
    if (result.ok) expect(result.value).toEqual(world);
  });

  it("names a missing required field", () => {
    const sample = worldSample();
    delete child(sample).id;
    delete child(sample).name;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].id", "maps[1].name"]);
  });

  it("requires a map's positive width and height", () => {
    const sample = worldSample();
    delete (sample.maps[0] as Record<string, unknown>).width;
    child(sample).height = -1;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[0].width", "maps[1].height"]);
  });

  it("rejects a frame with a negative size, naming its path", () => {
    const sample = worldSample();
    child(sample).frame.width = -400;
    const errors = errorsOf(validateWorldFileV2(sample));
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("maps[1].frame.width");
    expect(errors[0].message).toMatch(/greater than 0/);
  });

  it("rejects a zero frame height", () => {
    const sample = worldSample();
    child(sample).frame.height = 0;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].frame.height"]);
  });

  it("says a NaN or Infinity is not a finite number", () => {
    const sample = worldSample();
    child(sample).frame.x = Number.NaN;
    child(sample).frame.y = Number.POSITIVE_INFINITY;
    const errors = errorsOf(validateWorldFileV2(sample));
    expect(errors.map((e) => e.path)).toEqual(["maps[1].frame.x", "maps[1].frame.y"]);
    for (const e of errors) expect(e.message).toMatch(/finite number/);
  });

  it("keeps a pin's label and style (ADR-0003 addendum)", () => {
    const sample = worldSample();
    const pin = { shape: "star", color: "#c33", labelMode: "always", priority: 10, labelMinZoom: -1 };
    Object.assign(firstOf(sample, "pins"), { label: "Old pier", pin });
    const result = validateWorldFileV2(sample);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.maps[1].pins?.[0]).toMatchObject({ label: "Old pier", pin });
  });

  it("keeps the map a pin opens, and rejects one that is not an id (R-83)", () => {
    const sample = worldSample();
    firstOf(sample, "pins").opensMap = "harbour";
    const result = validateWorldFileV2(sample);
    expect(result.ok && result.value.maps[1].pins?.[0].opensMap).toBe("harbour");
    for (const bad of ["", 3, ["harbour"]]) {
      firstOf(sample, "pins").opensMap = bad;
      expect(errorsOf(validateWorldFileV2(sample)).map((e) => e.path)).toEqual(["maps[1].pins[0].opensMap"]);
    }
  });

  it("rejects a pin style with an unknown key, shape or label mode, or a priority past 10", () => {
    const sample = worldSample();
    firstOf(sample, "pins").pin = { shape: "hexagon", labelMode: "sometimes", priority: 11, size: 3 };
    expect(paths(validateWorldFileV2(sample)).sort()).toEqual([
      "maps[1].pins[0].pin.labelMode",
      "maps[1].pins[0].pin.priority",
      "maps[1].pins[0].pin.shape",
      "maps[1].pins[0].pin.size",
    ]);
  });

  it("rejects free text in a pin style's preset, colour or icon (it would ship unscanned)", () => {
    const sample = worldSample();
    firstOf(sample, "pins").pin = { preset: "%%cult safehouse%%", color: "secret red", icon: "ZZ SECRET" };
    expect(paths(validateWorldFileV2(sample)).sort()).toEqual([
      "maps[1].pins[0].pin.color",
      "maps[1].pins[0].pin.icon",
      "maps[1].pins[0].pin.preset",
    ]);
  });

  it("accepts a preset id, a hex/rgb/hsl colour and an icon name", () => {
    for (const color of ["#c33", "#a1b2c3d4", "rgb(10, 20, 30)", "hsla(40 80% 50% / 0.5)"]) {
      const sample = worldSample();
      firstOf(sample, "pins").pin = { preset: "resonance_site", color, icon: "map-pin" };
      expect(validateWorldFileV2(sample).ok).toBe(true);
    }
  });

  it("rejects a colour that isn't one: wrong hex length, junk or empty calls (R-47)", () => {
    for (const color of ["#12345", "#1234567", "rgb()", "rgb(,,,)", "hsl(....)", "rgb(1 2)"]) {
      const sample = worldSample();
      firstOf(sample, "pins").pin = { color };
      expect(paths(validateWorldFileV2(sample)), color).toEqual(["maps[1].pins[0].pin.color"]);
    }
  });

  it("rejects a pin label with an unclosed DM block or a secret marker (R-47)", () => {
    for (const label of ["Pier %%smugglers", "Pier :::dm smugglers", "Pier {{secret:x}}"]) {
      const sample = worldSample();
      firstOf(sample, "pins").label = label;
      expect(paths(validateWorldFileV2(sample)), label).toEqual(["maps[1].pins[0].label"]);
    }
    const closed = worldSample();
    firstOf(closed, "pins").label = "Pier %%smugglers%%";
    expect(validateWorldFileV2(closed).ok).toBe(true);
  });

  it("rejects DM text in a name or unit that ships as written", () => {
    const world = worldSample();
    world.world.name = "Astrath %%dm%%";
    (world.maps[0].scale as Record<string, unknown>).unitLabel = "mi %%dm%%";
    (world as Record<string, unknown>).calendar = {
      name: "Tides %%dm%%",
      epochName: "AE {{secret:x}}",
      months: [{ name: "Ebb :::dm x :::", days: 30 }],
    };
    expect(paths(validateWorldFileV2(world)).sort()).toEqual([
      "calendar.epochName",
      "calendar.months[0].name",
      "calendar.name",
      "maps[0].scale.unitLabel",
      "world.name",
    ]);
    const campaign = { id: "main", name: "Main %%dm%%", maps: {}, notes: "vault" };
    expect(paths(validateCampaignFileV2(campaign))).toEqual(["name"]);
  });

  it("drops an empty pin style", () => {
    const sample = worldSample();
    firstOf(sample, "pins").pin = {};
    const result = validateWorldFileV2(sample);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.maps[1].pins?.[0]).not.toHaveProperty("pin");
  });

  it("rejects a non-string pin label", () => {
    const sample = worldSample();
    firstOf(sample, "pins").label = 7;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].pins[0].label"]);
  });

  it("rejects a per-campaign visibility with a non-string value", () => {
    const sample = worldSample();
    (firstOf(sample, "pins").visibility as Record<string, unknown>).main = 3;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].pins[0].visibility.main"]);
  });

  it("rejects a visibility that is neither a string nor a mapping", () => {
    const sample = worldSample();
    (sample.maps[0] as Record<string, unknown>).visibility = ["player"];
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[0].visibility"]);
  });

  it("keeps an invalid visibility string as written (the resolver makes it dm)", () => {
    const sample = worldSample();
    sample.maps[0].visibility = { main: "plyer", sandbox: "rumor" };
    firstOf(sample, "regions").visibility = "secret";
    const result = validateWorldFileV2(sample);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.maps[0].visibility).toEqual({ main: "plyer", sandbox: "rumor" });
    expect(result.value.maps[1].regions![0].visibility).toBe("secret");
  });

  it("keeps a missing visibility missing (the resolver makes it dm)", () => {
    const sample = worldSample();
    delete (sample.maps[0] as Record<string, unknown>).visibility;
    const result = validateWorldFileV2(sample);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.maps[0].visibility).toBeUndefined();
  });

  it("keeps a note entry with no basedOn (rule 6 resolves it to dm)", () => {
    const sample = worldSample();
    delete (sample.notes["harbour-master"] as Record<string, unknown>).basedOn;
    expect(validateWorldFileV2(sample).ok).toBe(true);
  });

  it("requires frame and enterZoom on a child map, and refuses them on a top-level map", () => {
    const sample = worldSample();
    delete (child(sample) as Record<string, unknown>).frame;
    delete child(sample).enterZoom;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].frame", "maps[1].enterZoom"]);

    const top = worldSample();
    (top.maps[0] as Record<string, unknown>).frame = { x: 0, y: 0, width: 1, height: 1, rotation: 0 };
    expect(paths(validateWorldFileV2(top))).toEqual(["maps[0].frame"]);
  });

  it("takes the side a child map's name stands at, one of four, and refuses it on a top-level map", () => {
    const sample = worldSample();
    child(sample).nameSide = "below";
    const read = validateWorldFileV2(sample);
    expect(read.ok && read.value.maps[1].nameSide).toBe("below");
    child(sample).nameSide = "under";
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].nameSide"]);

    const top = worldSample();
    (top.maps[0] as Record<string, unknown>).nameSide = "below";
    expect(paths(validateWorldFileV2(top))).toEqual(["maps[0].nameSide"]);
  });

  it("reports only the type error for a non-string parent", () => {
    const sample = worldSample();
    child(sample).parent = 5;
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].parent"]);
  });

  it("reports only the parent's error for an invalid parent on a map with no frame", () => {
    for (const parent of ["", 5]) {
      const sample = worldSample();
      child(sample).parent = parent;
      delete (child(sample) as Record<string, unknown>).frame;
      delete child(sample).enterZoom;
      expect(paths(validateWorldFileV2(sample)), String(parent)).toEqual(["maps[1].parent"]);
    }
  });

  it("rejects empty id references", () => {
    const sample = worldSample();
    child(sample).parent = "";
    firstOf(sample, "regions").entityId = " ";
    firstOf(sample, "pins").note = "";
    firstOf(sample, "sound").regionId = "";
    const errors = errorsOf(validateWorldFileV2(sample));
    expect(errors.map((e) => e.path)).toEqual([
      "maps[1].parent",
      "maps[1].regions[0].entityId",
      "maps[1].pins[0].note",
      "maps[1].sound[0].regionId",
    ]);
    for (const e of errors) expect(e.message).toBe("must not be empty");
  });

  it("reports a misspelled field and a plan-style region note: as unknown fields", () => {
    const sample = worldSample();
    const map = sample.maps[0] as Record<string, unknown>;
    map.visiblity = map.visibility;
    delete map.visibility;
    firstOf(sample, "regions").note = "salt-marsh";
    const errors = errorsOf(validateWorldFileV2(sample));
    expect(errors).toEqual([
      { path: "maps[0].visiblity", message: "unknown field" },
      { path: "maps[1].regions[0].note", message: "unknown field" },
    ]);
  });

  it("reports unknown fields in nested blocks and world-level settings", () => {
    const sample = worldSample() as WorldSample & Record<string, unknown>;
    sample.fog = [];
    child(sample).frame.depth = 1;
    (sample.water as Record<string, unknown>).waves = 3;
    expect(paths(validateWorldFileV2(sample))).toEqual(["fog", "water.waves", "maps[1].frame.depth"]);
  });

  it("refuses soundscape areas: they live in sound", () => {
    const sample = worldSample();
    (sample.maps[0] as Record<string, unknown>).soundscape = { enabled: true, areas: [] };
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[0].soundscape.areas"]);
  });

  it("needs at least 3 points for a region or a sound area", () => {
    const sample = worldSample();
    firstOf(sample, "regions").points = [
      [0, 0],
      [1, 1],
    ];
    firstOf(sample, "sound").points = [];
    expect(paths(validateWorldFileV2(sample))).toEqual(["maps[1].regions[0].points", "maps[1].sound[0].points"]);
  });

  it("names errors in the world-level blocks", () => {
    const sample: Record<string, unknown> = worldSample();
    sample.calendar = { months: [{ name: "Thaw", days: 0 }] };
    sample.import = { folders: { npc: 4 } };
    sample.water = { intensity: "high" };
    sample.assetCredits = { "a.png": { credit: 1, enabled: "yes" } };
    expect(paths(validateWorldFileV2(sample))).toEqual([
      "calendar.months[0].days",
      "assetCredits[\"a.png\"].credit",
      "assetCredits[\"a.png\"].enabled",
      "import.folders.npc",
      "import.defaultFolder",
      "water.intensity",
    ]);
  });

  it("reads a v1-style asset credit with no enabled as disabled", () => {
    const sample = worldSample();
    (sample as Record<string, unknown>).assetCredits = { "a.png": { credit: "Art by K" } };
    const result = validateWorldFileV2(sample);
    expect(result.ok && result.value.assetCredits).toEqual({ "a.png": { credit: "Art by K", enabled: false } });
  });

  it("reports every structural error at once", () => {
    const sample = worldSample();
    (sample.maps[0] as { layers: Record<string, unknown>[] }).layers[0].src = 5;
    (child(sample).zoom as { min: number }).min = 10;
    (child(sample).routes as { waypoints: unknown[] }[])[0].waypoints.push([1]);
    expect(paths(validateWorldFileV2(sample))).toEqual([
      "maps[0].layers[0].src",
      "maps[1].zoom",
      "maps[1].routes[0].waypoints[2]",
    ]);
  });

  it("quotes note ids that aren't plain ids in paths", () => {
    const sample = worldSample();
    sample.notes["the old.mill"] = { visibility: 7 };
    expect(paths(validateWorldFileV2(sample))).toEqual(['notes["the old.mill"].visibility']);
  });

  it("refuses prototype keys in notes and per-campaign visibility", () => {
    const parsed = yaml.load(
      [
        "schemaVersion: 2",
        "world: { id: w, name: W }",
        "maps:",
        "  - id: m",
        "    name: M",
        "    width: 10",
        "    height: 10",
        "    layers: []",
        "    scale: { unitsPerPixel: 1, unitLabel: mi }",
        "    zoom: { min: 0, max: 1 }",
        "    visibility: { __proto__: player, main: player }",
        "notes:",
        "  __proto__: { visibility: player }",
        "  constructor: { visibility: player }",
      ].join("\n"),
    );
    expect(paths(validateWorldFileV2(parsed))).toEqual([
      "maps[0].visibility.__proto__",
      "notes.__proto__",
      "notes.constructor",
    ]);
    expect(({} as Record<string, unknown>).visibility).toBeUndefined();
  });

  it("builds records on a null prototype", () => {
    const result = validateWorldFileV2(worldSample());
    expect(result.ok && Object.getPrototypeOf(result.value.notes)).toBeNull();
  });
});

describe("a picture's blend recipe (R-122)", () => {
  const withBlend = (blend: unknown) => {
    const w = worldSample();
    Object.assign((w.maps[0].layers as object[])[0], { blend });
    return w;
  };
  const at = "maps[0].layers[0].blend";

  it("takes every setting, or none", () => {
    const whole = withBlend({
      engine: 1,
      trim: 0.05,
      leaveOut: [
        [
          [0, 0],
          [0.3, 0],
          [0.3, 0.2],
        ],
      ],
      fade: 0.07,
      coast: 0.5,
      glow: 0.6,
      land: 12,
      sea: [[0.8, 0.1]],
    });
    expect(validateWorldFileV2(whole)).toEqual({ ok: true, value: whole });
    for (const recipe of [{}, { engine: 2 }, { land: "auto" }])
      expect(validateWorldFileV2(withBlend(recipe))).toEqual({
        ok: true,
        value: withBlend(recipe),
      });
  });

  it("names what is wrong", () => {
    const bad = withBlend({
      engine: 3,
      trim: 0.4,
      leaveOut: [
        [
          [0, 0],
          [1, 0],
        ],
        [
          [0, 0],
          [40, 0],
          [0, 1],
        ],
      ],
      fade: 1,
      coast: "rough",
      glow: -0.1,
      land: "blue",
      sea: [[0.5, 0.5], [0.5, 40]],
      soft: true,
    });
    expect(errorsOf(validateWorldFileV2(bad)).map((e) => `${e.path} ${e.message}`)).toEqual([
      `${at}.soft unknown field`,
      `${at}.engine must be 1 or 2, got number 3`,
      `${at}.leaveOut[0] needs at least 3 points, got 2`,
      `${at}.leaveOut[1][1] must be a part of the picture: both numbers from 0 to 1`,
      `${at}.sea[1] must be a part of the picture: both numbers from 0 to 1`,
      `${at}.land must be auto or a number, got "blue"`,
      `${at}.trim must be from 0 to 0.3, got 0.4`,
      `${at}.fade must be from 0 to 0.5, got 1`,
      `${at}.coast must be a finite number, got "rough"`,
      `${at}.glow must be from 0 to 1, got -0.1`,
    ]);
    expect(paths(validateWorldFileV2(withBlend(true)))).toEqual([at]);
  });

  it("into land: the edge's own settings, and none of the sea's (R-125)", () => {
    const leaveOut = [triangle().map(([x, y]) => [x / 100, y / 100])];
    const whole = withBlend({ into: "land", trim: 0.02, fade: 0.1, coast: 0.3, leaveOut });
    expect(validateWorldFileV2(whole)).toEqual({ ok: true, value: whole });
    expect(validateWorldFileV2(withBlend({ into: "sea", glow: 0.5 })).ok).toBe(true);
    const bad = withBlend({ into: "land", sea: [[0.5, 0.5]], glow: 0.6, land: "auto" });
    expect(paths(validateWorldFileV2(bad))).toEqual([`${at}.sea`, `${at}.glow`, `${at}.land`]);
    expect(paths(validateWorldFileV2(withBlend({ into: "fog" })))).toEqual([`${at}.into`]);
  });
});

describe("validateCampaignFileV2", () => {
  it("accepts the plan's sample and returns it typed", () => {
    const sample = campaignSample();
    expect(validateCampaignFileV2(sample)).toEqual({ ok: true, value: sample });
  });

  it("names a missing required field", () => {
    const { id: _id, ...noId } = campaignSample();
    expect(paths(validateCampaignFileV2(noId))).toEqual(["id"]);
  });

  it("rejects a wrong map state", () => {
    const sample = campaignSample();
    sample.maps.saltmere.state = "revealed";
    expect(paths(validateCampaignFileV2(sample))).toEqual(["maps.saltmere.state"]);
  });

  it("reads a missing notes field as hidden, never vault", () => {
    const { notes: _notes, ...noNotes } = campaignSample();
    const result = validateCampaignFileV2(noNotes);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.notes).toBe("hidden");
  });

  it("rejects a notes value other than vault or hidden, null included", () => {
    expect(paths(validateCampaignFileV2({ ...campaignSample(), notes: "player" }))).toEqual(["notes"]);
    expect(paths(validateCampaignFileV2({ ...campaignSample(), notes: null }))).toEqual(["notes"]);
  });

  it("reads a missing maps field as no maps (every map unknown), but rejects maps: null", () => {
    const result = validateCampaignFileV2({ id: "sandbox", name: "Sandbox" });
    expect(result).toEqual({ ok: true, value: { id: "sandbox", name: "Sandbox", maps: {}, notes: "hidden" } });
    expect(paths(validateCampaignFileV2({ ...campaignSample(), maps: null }))).toEqual(["maps"]);
  });

  it("rejects a malformed fog polygon and a negative feather", () => {
    const sample = campaignSample();
    sample.maps.varn.reveals = [[[0, 0], "x"]];
    sample.maps.varn.featherPx = -1;
    expect(paths(validateCampaignFileV2(sample))).toEqual(["maps.varn.reveals[0][1]", "maps.varn.featherPx"]);
  });

  it("reports unknown fields in the file and in a map entry", () => {
    const sample = campaignSample() as ReturnType<typeof campaignSample> & Record<string, unknown>;
    sample.fog = {};
    sample.maps.saltmere.reveal = [];
    expect(paths(validateCampaignFileV2(sample))).toEqual(["fog", "maps.saltmere.reveal"]);
  });

  it("refuses a __proto__ map id from parsed YAML", () => {
    const parsed = yaml.load("id: main\nname: Main\nmaps:\n  __proto__: { state: open }\n  varn: { state: open }\n");
    expect(paths(validateCampaignFileV2(parsed))).toEqual(["maps.__proto__"]);
  });
});
