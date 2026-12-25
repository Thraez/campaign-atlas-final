/**
 * Tests for src/atlas/yaml/buildFullWorldYaml.ts — the pure function that
 * emits a complete world.yaml body from in-memory editor state.
 *
 * Pin the contract:
 *  - Dump → load round-trip preserves every field the editor controls.
 *  - The output is parsed back by the SAME loader the build pipeline uses
 *    (scripts/atlas/loadWorldConfig.ts), so we can be confident a Save
 *    won't tank the next rebuild.
 *  - The leading comment block of the existing file is preserved
 *    byte-for-byte (delegated to serializeWorldYaml — covered there too,
 *    but re-asserted here to keep this test self-contained).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import yaml from "js-yaml";
import {
  buildFullWorldYaml,
  EDITOR_OWNED_KEYS,
  WorldYamlUnreadableError,
} from "@/atlas/yaml/buildFullWorldYaml";
import { liveContentIsV2 } from "../../scripts/atlas/liveContent";
import { loadWorldConfig, resolveCredits } from "../../scripts/atlas/loadWorldConfig";
import type { FogOverlay, MapDocument, Region, Route, WorldCalendar } from "@/atlas/content/schema";

const WORLD = "test-world";

let tmpRoot: string;

function loadEmitted(yaml: string) {
  const dir = path.join(tmpRoot, WORLD, "_atlas");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "world.yaml"), yaml);
  return loadWorldConfig(tmpRoot, WORLD);
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "build-full-world-yaml-"));
});
afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function makeMap(over: Partial<MapDocument> = {}): MapDocument {
  return {
    id: "m1",
    worldId: WORLD,
    name: "Main",
    width: 1000,
    height: 800,
    layers: [],
    ...over,
  };
}

describe("buildFullWorldYaml — round-trip", () => {
  it("emits a minimal valid world.yaml from one map with no geometry", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.schemaVersion).toBe(1);
    expect(cfg.maps).toHaveLength(1);
    expect(cfg.maps[0].id).toBe("m1");
    expect(cfg.maps[0].name).toBe("Main");
    expect(cfg.maps[0].width).toBe(1000);
    expect(cfg.maps[0].height).toBe(800);
    expect(cfg.maps[0].layers).toEqual([]);
  });

  it("preserves layers in order with rounded geometry", () => {
    const map = makeMap({
      layers: [
        {
          id: "L1",
          src: "atlas/assets/maps/a.png",
          x: 10.7,
          y: 20.2,
          width: 100.6,
          height: 50.4,
          opacity: 1,
          zIndex: 20,
        },
        {
          id: "L2",
          src: "atlas/assets/maps/b.png",
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          opacity: 0.8,
          zIndex: 30,
        },
      ],
    });
    const out = buildFullWorldYaml({
      maps: [map],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.maps[0].layers).toHaveLength(2);
    expect(cfg.maps[0].layers[0]).toMatchObject({
      id: "L1",
      x: 11,
      y: 20,
      width: 101,
      height: 50,
      opacity: 1,
      zIndex: 20,
    });
    expect(cfg.maps[0].layers[1]).toMatchObject({
      id: "L2",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      opacity: 0.8,
      zIndex: 30,
    });
  });

  it("preserves scale and grid metadata", () => {
    const map = makeMap({
      scale: { unitsPerPixel: 0.05, unitLabel: "mi" },
      grid: { kind: "hex", size: 5000, color: "rgba(255,255,255,0.06)", enabled: false },
      oceanColor: "#18313f",
      wrapX: false,
    });
    const out = buildFullWorldYaml({
      maps: [map],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.maps[0].scale).toEqual({ unitsPerPixel: 0.05, unitLabel: "mi" });
    expect(cfg.maps[0].grid).toEqual({
      kind: "hex",
      size: 5000,
      color: "rgba(255,255,255,0.06)",
      enabled: false,
    });
    expect(cfg.maps[0].oceanColor).toBe("#18313f");
    expect(cfg.maps[0].wrapX).toBe(false);
  });

  it("round-trips regions nested under maps", () => {
    const region: Region = {
      id: "r1",
      mapId: "m1",
      name: "Forest",
      points: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
      visibility: "player",
      color: "#7fb069",
      fillOpacity: 0.18,
      strokeOpacity: 0.85,
    };
    const out = buildFullWorldYaml({
      maps: [makeMap({ regions: [region] })],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.regions).toHaveLength(1);
    expect(cfg.regions[0]).toMatchObject({
      id: "r1",
      mapId: "m1",
      name: "Forest",
      visibility: "player",
      color: "#7fb069",
    });
    expect(cfg.regions[0].points).toEqual([
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ]);
  });

  it("round-trips routes with coord and entityId waypoints", () => {
    const route: Route = {
      id: "rt1",
      mapId: "m1",
      name: "Trade Road",
      visibility: "player",
      mode: "horse",
      speed: 6,
      color: "#cfd6dc",
      weight: 3,
      dashed: false,
      waypoints: [[0, 0], { entityId: "thornhold" }, [200, 200]],
    };
    const out = buildFullWorldYaml({
      maps: [makeMap({ routes: [route] })],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.routes).toHaveLength(1);
    expect(cfg.routes[0].name).toBe("Trade Road");
    expect(cfg.routes[0].mode).toBe("horse");
    expect(cfg.routes[0].speed).toBe(6);
    expect(cfg.routes[0].waypoints).toEqual([[0, 0], { entityId: "thornhold" }, [200, 200]]);
  });

  it("round-trips fog with reveals", () => {
    const fog: FogOverlay = {
      mapId: "m1",
      enabled: true,
      color: "rgba(0,0,0,0.55)",
      reveals: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
        [
          [100, 100],
          [150, 100],
          [150, 150],
          [100, 150],
        ],
      ],
    };
    const out = buildFullWorldYaml({
      maps: [makeMap({ fog })],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.fogs).toHaveLength(1);
    expect(cfg.fogs[0].mapId).toBe("m1");
    expect(cfg.fogs[0].enabled).toBe(true);
    expect(cfg.fogs[0].reveals).toHaveLength(2);
    expect(cfg.fogs[0].reveals[0]).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
  });

  it("omits empty regions/routes/fog from output so loadWorldConfig stays terse", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      existing: null,
    });
    // No `regions:`, `routes:`, `fog:` keys.
    expect(out).not.toMatch(/^\s*regions:\s*$/m);
    expect(out).not.toMatch(/^\s*routes:\s*$/m);
    expect(out).not.toMatch(/^\s*fog:\s*$/m);
  });

  it("emits fog when disabled-but-has-reveals or enabled-but-empty", () => {
    // Authored reveals but currently disabled — preserve them.
    const map = makeMap({
      fog: {
        mapId: "m1",
        enabled: false,
        reveals: [
          [
            [0, 0],
            [5, 0],
            [5, 5],
          ],
        ],
      },
    });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    const cfg = loadEmitted(out)!;
    expect(cfg.fogs).toHaveLength(1);
    expect(cfg.fogs[0].enabled).toBe(false);
    expect(cfg.fogs[0].reveals).toHaveLength(1);
  });

  it("round-trips a calendar", () => {
    const calendar: WorldCalendar = {
      name: "Sundering",
      epochName: "After Sundering",
      daysPerWeek: 7,
      months: [
        { name: "Frostfall", days: 30 },
        { name: "Sunwane", days: 31 },
      ],
    };
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      calendar,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.calendar).toEqual(calendar);
  });

  it("preserves map order across multiple maps", () => {
    const out = buildFullWorldYaml({
      maps: [
        makeMap({ id: "alpha", name: "Alpha" }),
        makeMap({ id: "beta", name: "Beta" }),
        makeMap({ id: "gamma", name: "Gamma" }),
      ],
      schemaVersion: 1,
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.maps.map((m) => m.id)).toEqual(["alpha", "beta", "gamma"]);
  });
});

describe("buildFullWorldYaml — comment preservation", () => {
  it("re-prepends the existing leading comment block", () => {
    const existing =
      "# Hand-written header line one\n" +
      "# Hand-written header line two\n" +
      "\n" +
      "schemaVersion: 1\nmaps: []\n";
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      existing,
    });
    expect(
      out.startsWith("# Hand-written header line one\n# Hand-written header line two\n\n"),
    ).toBe(true);
    // The body still parses.
    const cfg = loadEmitted(out)!;
    expect(cfg.maps[0].id).toBe("m1");
  });

  it("emits the default boilerplate when no existing file is given", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      existing: null,
    });
    expect(out).toContain("# World atlas");
    expect(out).toContain("# CANON: YAML / Markdown frontmatter is the source of truth.");
  });

  it("preserves the astrath-deeprealm 9-line header byte-for-byte", () => {
    const existing =
      "# Astrath Deeprealm — map / region / fog / route / calendar config.\n" +
      "#\n" +
      "# CANON: YAML / Markdown frontmatter is the source of truth. Generated\n" +
      "# artifacts (public/atlas/atlas.json, search-index.json) are DERIVED — never\n" +
      "# edit them by hand. Visual edits in /atlas/edit emit a YAML patch that is\n" +
      "# pasted here and committed.\n" +
      "#\n" +
      "# IMPORTANT: This file must be PURE YAML. Do NOT paste markdown code fences\n" +
      "# (```yaml) from exported patch files.\n" +
      "\n" +
      "schemaVersion: 1\n" +
      "maps:\n" +
      "  - id: astrath-deeprealm-overview\n";
    const out = buildFullWorldYaml({
      maps: [makeMap({ id: "astrath-deeprealm-overview", name: "Overview" })],
      schemaVersion: 1,
      existing,
    });
    expect(
      out.startsWith("# Astrath Deeprealm — map / region / fog / route / calendar config.\n"),
    ).toBe(true);
    expect(out).toContain("# IMPORTANT: This file must be PURE YAML.");
  });
});

describe("buildFullWorldYaml — schema version", () => {
  it("omits schemaVersion when not given (loader will default)", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      existing: null,
    });
    expect(out).not.toMatch(/^schemaVersion:/m);
  });
});

describe("buildFullWorldYaml — soundscape round-trip", () => {
  it("round-trips soundscape config through YAML", () => {
    const map = makeMap({
      soundscape: {
        enabled: true,
        masterGain: 0.7,
        areas: [
          {
            id: "area-tavern",
            name: " Tavern ",
            bed: { src: "audio/tavern.ogg", gain: 0.8 },
            points: [
              [0, 0],
              [100, 0],
              [100, 100],
              [0, 100],
            ],
            visibility: "player" as const,
          },
        ],
      },
    });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    const cfg = loadEmitted(out)!;
    const sc = cfg.maps[0].soundscape;
    expect(sc).toBeDefined();
    expect(sc!.enabled).toBe(true);
    expect(sc!.masterGain).toBe(0.7);
    expect(sc!.areas).toHaveLength(1);
    expect(sc!.areas![0].id).toBe("area-tavern");
    expect(sc!.areas![0].bed.src).toBe("audio/tavern.ogg");
    expect(sc!.areas![0].bed.gain).toBe(0.8);
    expect(sc!.areas![0].name).toBe("Tavern"); // trimmed on save, not while typing
  });

  it("omits soundscape key when undefined", () => {
    const out = buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing: null });
    expect(out).not.toMatch(/soundscape:/);
  });
});

describe("buildFullWorldYaml — water round-trip", () => {
  it("round-trips water config with all non-default fields", () => {
    const map = makeMap({
      water: { enabled: true, intensity: 0.8, speed: 0.6, crestColor: "#aabbcc" },
    });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    const cfg = loadEmitted(out)!;
    const w = cfg.maps[0].water;
    expect(w).toBeDefined();
    expect(w!.enabled).toBe(true);
    expect(w!.intensity).toBe(0.8);
    expect(w!.speed).toBe(0.6);
    expect(w!.crestColor).toBe("#aabbcc");
  });

  it("round-trips water with enabled:false (and no intensity/speed)", () => {
    const map = makeMap({ water: { enabled: false } });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    const cfg = loadEmitted(out)!;
    const w = cfg.maps[0].water;
    expect(w!.enabled).toBe(false);
    expect(w!.intensity).toBeUndefined();
    expect(w!.speed).toBeUndefined();
  });

  it("omits intensity/speed from YAML when they equal the defaults", () => {
    // DEFAULT_WATER: { intensity: 0.35, speed: 0.3 } — waterToYamlObject skips them
    const map = makeMap({ water: { enabled: true, intensity: 0.35, speed: 0.3 } });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    expect(out).not.toMatch(/intensity:/);
    expect(out).not.toMatch(/speed:/);
    // Round-trip: sanitizeWater only stores what's in the YAML, so intensity/speed are absent
    const cfg = loadEmitted(out)!;
    expect(cfg.maps[0].water!.intensity).toBeUndefined();
    expect(cfg.maps[0].water!.speed).toBeUndefined();
  });
});

describe("buildFullWorldYaml — world name round-trip", () => {
  it("round-trips a world name", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      name: "Astrath Deeprealm",
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.name).toBe("Astrath Deeprealm");
  });

  it("omits the name key from YAML when opts.name is absent", () => {
    const out = buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing: null });
    expect(out).not.toMatch(/^name:/m);
    const cfg = loadEmitted(out)!;
    expect(cfg.name).toBeUndefined();
  });
});

describe("buildFullWorldYaml — credits round-trip", () => {
  it("round-trips credits with explicit false values", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      credits: { badges: false, page: false },
      existing: null,
    });
    const cfg = loadEmitted(out)!;
    expect(cfg.credits.badges).toBe(false);
    expect(cfg.credits.page).toBe(false);
  });

  it("omits credits key from YAML when opts.credits is absent", () => {
    const out = buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing: null });
    expect(out).not.toMatch(/^credits:/m);
    // loadWorldConfig defaults both to true when the key is absent
    const cfg = loadEmitted(out)!;
    expect(cfg.credits.badges).toBe(true);
    expect(cfg.credits.page).toBe(true);
  });
});

describe("buildFullWorldYaml — layer optional fields", () => {
  it("round-trips layer rotation and tileSrc", () => {
    const map = makeMap({
      layers: [
        {
          id: "L1",
          src: "atlas/assets/maps/a.png",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          opacity: 1,
          zIndex: 10,
          rotation: 45,
          tileSrc: "atlas/assets/maps/tile.png",
        },
      ],
    });
    const out = buildFullWorldYaml({ maps: [map], schemaVersion: 1, existing: null });
    const cfg = loadEmitted(out)!;
    expect(cfg.maps[0].layers[0].rotation).toBe(45);
    expect(cfg.maps[0].layers[0].tileSrc).toBe("atlas/assets/maps/tile.png");
  });
});

describe("buildFullWorldYaml — keeps keys the editor doesn't model", () => {
  it("keeps the import: block and an unknown top-level key from the existing file", () => {
    const existing =
      "# header\n\n" +
      "schemaVersion: 1\n" +
      "maps:\n  - id: m1\n    name: Old\n    width: 10\n    height: 10\n    layers: []\n" +
      "import:\n  folders:\n    npc: npcs\n    region: regions\n  defaultFolder: imports\n" +
      "dmNotes:\n  owner: thraez\n  tags: [a, b]\n";
    const out = buildFullWorldYaml({
      maps: [makeMap({ name: "New" })],
      schemaVersion: 1,
      existing,
    });
    const parsed = yaml.load(out) as Record<string, unknown>;
    expect(parsed.import).toEqual({
      folders: { npc: "npcs", region: "regions" },
      defaultFolder: "imports",
    });
    expect(parsed.dmNotes).toEqual({ owner: "thraez", tags: ["a", "b"] });
    // The editor-owned key is still replaced, and the file's key order is kept.
    expect((parsed.maps as Array<{ name: string }>)[0].name).toBe("New");
    expect(Object.keys(parsed)).toEqual(["schemaVersion", "maps", "import", "dmNotes"]);
    expect(out.startsWith("# header\n\n")).toBe(true);
    const cfg = loadEmitted(out)!;
    expect(cfg.importConfig.folders.npc).toBe("npcs");
  });

  it("refuses to save over an existing world.yaml that doesn't parse", () => {
    const existing = "schemaVersion: 1\nimport:\n  folders: [unclosed\n";
    expect(() => buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing })).toThrow(
      WorldYamlUnreadableError,
    );
    expect(() =>
      buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing: "- a\n- b\n" }),
    ).toThrow(/import:/);
  });

  it("still saves when the existing file is empty or absent", () => {
    for (const existing of [null, "", "# only a comment\n"]) {
      const out = buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing });
      expect(loadEmitted(out)!.maps[0].id).toBe("m1");
    }
  });

  it("lists every top-level key it emits in EDITOR_OWNED_KEYS", () => {
    // Every owned field set (credits non-default so it's emitted), no existing
    // file, so the output holds exactly the owned keys.
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      name: "W",
      calendar: { months: [{ name: "M", days: 30 }] },
      credits: { badges: false, page: false },
      assetCredits: { "atlas/a.png": { credit: "x", enabled: true } },
      existing: null,
    });
    const keys = Object.keys(yaml.load(out) as Record<string, unknown>);
    expect(keys.length).toBe(6);
    for (const k of keys) expect(EDITOR_OWNED_KEYS.has(k)).toBe(true);
  });

  it("treats the loader's default credits as absent (matches resolveCredits)", () => {
    const out = buildFullWorldYaml({
      maps: [makeMap()],
      schemaVersion: 1,
      credits: resolveCredits(undefined),
      existing: "maps: []\n",
    });
    expect(out).not.toMatch(/^credits:/m);
  });

  it("drops legacy top-level regions/fog/routes (the editor folds them into maps)", () => {
    const existing =
      "maps:\n  - id: m1\n    name: Old\n    width: 10\n    height: 10\n    layers: []\n" +
      "regions:\n  - id: r1\n    mapId: m1\n    name: R\n    points: [[0, 0], [1, 0], [1, 1]]\n";
    const out = buildFullWorldYaml({ maps: [makeMap()], schemaVersion: 1, existing });
    const parsed = yaml.load(out) as Record<string, unknown>;
    expect(parsed.regions).toBeUndefined();
  });

  // Only while the live content is still v1; gone at retire (R-67).
  it.skipIf(liveContentIsV2(path.resolve(__dirname, "../..")))(
    "round-trips the real world.yaml: same top-level keys and the same import: value",
    () => {
      const contentRoot = path.resolve(__dirname, "../../content");
      const worldId = "astrath-deeprealm";
      const raw = fs.readFileSync(path.join(contentRoot, worldId, "_atlas", "world.yaml"), "utf8");
      const before = loadWorldConfig(contentRoot, worldId)!;
      // Save an unchanged map: feed the loader's own projection back in, the
      // way the editor feeds atlas.json's.
      const out = buildFullWorldYaml({
        maps: before.maps,
        schemaVersion: before.schemaVersion,
        name: before.name,
        calendar: before.calendar,
        credits: before.credits,
        assetCredits: before.assetCredits,
        existing: raw,
      });
      const rawParsed = yaml.load(raw) as Record<string, unknown>;
      const outParsed = yaml.load(out) as Record<string, unknown>;
      expect(Object.keys(outParsed)).toEqual(Object.keys(rawParsed));
      expect(rawParsed.import).toBeDefined();
      expect(outParsed.import).toEqual(rawParsed.import);
      const after = loadEmitted(out)!;
      expect(after.importConfig).toEqual(before.importConfig);
      expect(after.maps.map((m) => m.id)).toEqual(before.maps.map((m) => m.id));
    },
  );
});

// R-02: a world.yaml item with no `visibility` loads as dm (ADR-0001 addendum),
// so Save must always write the key, or a player region the DM drew would
// silently drop off the player site on the next build.
describe("buildFullWorldYaml — always writes visibility on regions, routes and sound-only areas", () => {
  const square: [number, number][] = [
    [0, 0],
    [100, 0],
    [100, 100],
  ];

  it("writes an explicit visibility for every region and route, and it round-trips", () => {
    const out = buildFullWorldYaml({
      maps: [
        makeMap({
          regions: [
            { id: "r-player", mapId: "m1", name: "P", points: square, visibility: "player" },
            { id: "r-rumor", mapId: "m1", name: "R", points: square, visibility: "rumor" },
          ],
          routes: [
            {
              id: "rt-player",
              mapId: "m1",
              name: "Road",
              visibility: "player",
              waypoints: [
                [0, 0],
                [10, 10],
              ],
            },
          ],
        }),
      ],
      existing: null,
    });
    const doc = yaml.load(out) as {
      maps: Array<{
        regions: Array<Record<string, unknown>>;
        routes: Array<Record<string, unknown>>;
      }>;
    };
    expect(doc.maps[0].regions.map((r) => r.visibility)).toEqual(["player", "rumor"]);
    expect(doc.maps[0].routes.map((r) => r.visibility)).toEqual(["player"]);
    const cfg = loadEmitted(out)!;
    expect(cfg.regions.map((r) => r.visibility)).toEqual(["player", "rumor"]);
    expect(cfg.routes.map((r) => r.visibility)).toEqual(["player"]);
  });

  it("writes dm for a region or route whose in-memory visibility is missing", () => {
    const out = buildFullWorldYaml({
      maps: [
        makeMap({
          regions: [{ id: "r1", mapId: "m1", name: "R", points: square } as unknown as Region],
          routes: [
            {
              id: "rt1",
              mapId: "m1",
              name: "Road",
              waypoints: [
                [0, 0],
                [10, 10],
              ],
            } as unknown as Route,
          ],
        }),
      ],
      existing: null,
    });
    const doc = yaml.load(out) as {
      maps: Array<{
        regions: Array<Record<string, unknown>>;
        routes: Array<Record<string, unknown>>;
      }>;
    };
    expect(doc.maps[0].regions[0].visibility).toBe("dm");
    expect(doc.maps[0].routes[0].visibility).toBe("dm");
  });

  it("writes visibility on sound-only areas (dm when missing) and none on ride-on areas", () => {
    const out = buildFullWorldYaml({
      maps: [
        makeMap({
          soundscape: {
            areas: [
              { id: "s-player", points: square, bed: { src: "a.ogg" }, visibility: "player" },
              { id: "s-missing", points: square, bed: { src: "b.ogg" } },
              { id: "s-ride", regionId: "r1", bed: { src: "c.ogg" } },
            ],
          },
        }),
      ],
      existing: null,
    });
    const doc = yaml.load(out) as {
      maps: Array<{ soundscape: { areas: Array<Record<string, unknown>> } }>;
    };
    const areas = doc.maps[0].soundscape.areas;
    expect(areas.map((a) => [a.id, a.visibility])).toEqual([
      ["s-player", "player"],
      ["s-missing", "dm"],
      ["s-ride", undefined],
    ]);
    expect("visibility" in areas[2]).toBe(false);
  });
});
