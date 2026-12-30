// @vitest-environment node
/**
 * R-18: fog is baked per campaign, and the fog scan reads it from source.
 * Built from a temp copy of the v2 test world (`content-next/`): `oskmark` is
 * fogged in `sandbox` (west half revealed) and open in `main`; `tallowford`'s
 * frame on oskmark is under sandbox's fog (ADR-0004 rule 4).
 *
 * - Each campaign's store holds only its own picture of oskmark: sandbox a
 *   redacted `.fog.png` (never the original), main the original (never
 *   sandbox's redacted one). Compared by bytes.
 * - The pin under sandbox's fog is absent from sandbox's atlas.json and
 *   search index, and present in main's.
 * - The frame-fogged city ships nothing to sandbox (map entry, image, pins,
 *   region, route, sound, child map) and ships in full to main.
 * - The fog scan, reading sandbox's campaign file: clean on the store; a
 *   dropped fog marker is 26, main's original image in the store is 13, and
 *   the city's map entry planted back is 15.
 * - A lane past the edge of its yard, over sandbox's fog on oskmark, is kept out
 *   of sandbox alone, and planted back is 15 (R-124). So is what sits on the yard
 *   past its edge, over the same fog (a sound: 21).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { planMapImages } from "../../../scripts/atlas/build/campaignStore";
import { tinyOgg } from "@/test/helpers/tinyOgg";
import { run as checkFogSafety } from "../../../scripts/check-fog-safety";
import { squareTowns } from "../helpers/squareTowns";

const ROOT = path.resolve(__dirname, "../../..");
const tmps: string[] = [];
afterAll(() => {
  for (const t of tmps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});
afterEach(() => vi.restoreAllMocks());

const silence = () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
};

function edit(root: string, rel: string, from: string, to: string) {
  const file = path.join(root, "content-next", rel);
  const text = fs.readFileSync(file, "utf8");
  expect(text, rel).toContain(from);
  fs.writeFileSync(file, text.replace(from, to));
}

const storeOf = (root: string, c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const content = (root: string, rel: string) => path.join(root, "content-next", rel);

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** True when `needle`'s bytes are inside any file under `dir`. */
const bytesInDir = (dir: string, needle: Buffer) =>
  walk(dir).some((f) => fs.readFileSync(f).indexOf(needle) !== -1);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsIn = (dir: string, words: string[]) => {
  const texts = walk(dir).map((f) => fs.readFileSync(f).toString("latin1"));
  return words.filter((w) =>
    texts.some((t) =>
      new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, "iu").test(t),
    ),
  );
};

interface Layer {
  id: string;
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
interface AtlasMap {
  id: string;
  parent?: string;
  layers: Layer[];
  fog?: Record<string, unknown>;
  regions?: { id: string }[];
  routes?: { id: string }[];
  soundscape?: { areas?: { regionId?: string }[] };
}
interface Atlas {
  maps: AtlasMap[];
  placements: { entityId: string; mapId: string; x: number; y: number }[];
}
const readAtlas = (store: string): Atlas =>
  JSON.parse(fs.readFileSync(path.join(store, "atlas.json"), "utf8"));
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));
const mapOf = (a: Atlas, id: string) => a.maps.find((m) => m.id === id);
const fileOf = (store: string, src: string) => path.join(store, src.replace(/^atlas\//, ""));

/** The city's items, added in the temp copy (the shared fixture's counts stay). */
const CITY_WORDS = [
  "tallowford",
  "Tallowford",
  "tallow-docks",
  "Tallow Docks",
  "chandler-lane",
  "Chandler Lane",
  "tallow-bells",
  "Tallow Bells",
  "tallowford-vaults",
  "Tallowford Vaults",
];

/** On the yard but past its edge, at x 435 and on of oskmark, whose fog in sandbox starts at 300. */
const PAST_THE_YARD = [
  "    pins:",
  "      - { note: haskel-thimbleby, x: 800, y: 50, visibility: player }",
  "    regions:",
  "      - id: kiln-shed",
  "        name: Kiln Shed",
  "        points: [[790, 20], [850, 20], [850, 80], [790, 80]]",
  "        visibility: player",
  "    routes:",
  "      - id: clay-path",
  "        name: Clay Path",
  "        waypoints: [[20, 50], [900, 50]]",
  "        visibility: player",
  "    sound:",
  "      - id: kiln-roar",
  "        name: Kiln Roar",
  "        points: [[790, 20], [850, 20], [850, 80]]",
  "        visibility: player",
  "        bed: { src: audio/tallow-bells.ogg }",
  "",
].join("\n");

/** A yard in oskmark's lit half, and a lane in the yard that goes on into sandbox's fog (R-124). */
async function addLane(root: string) {
  const at = (id: string, name: string, parent: string, frame: string) =>
    [
      `  - id: ${id}`,
      `    name: ${name}`,
      "    width: 200",
      "    height: 100",
      "    visibility: player",
      `    parent: ${parent}`,
      `    frame: { ${frame}, rotation: 0 }`,
      "    enterZoom: 2",
      "    layers:",
      `      - { id: base, src: images/${id}.png, x: 0, y: 0, width: 200, height: 100 }`,
      "    scale: { unitsPerPixel: 0.01, unitLabel: mi }",
      "    zoom: { min: 0, max: 4 }",
      "",
    ].join("\n");
  edit(
    root,
    "quessaly/_atlas/world.yaml",
    "  - id: mirefold\n",
    at("wicker-yard", "Wicker Yard", "oskmark", "x: 200, y: 60, width: 60, height: 30") +
      PAST_THE_YARD +
      at("tinker-lane", "Tinker Lane", "wicker-yard", "x: 190, y: 0, width: 400, height: 200") +
      "  - id: mirefold\n",
  );
  for (const c of ["main", "sandbox"]) {
    edit(
      root,
      `_atlas/campaigns/${c}.yaml`,
      "  tallowford:\n",
      "  wicker-yard:\n    state: open\n  tinker-lane:\n    state: open\n  tallowford:\n",
    );
  }
  for (const [id, r] of [
    ["wicker-yard", 40],
    ["tinker-lane", 170],
  ] as const) {
    const background = { r, g: 80, b: 60, alpha: 1 };
    await sharp({ create: { width: 200, height: 100, channels: 4, background } })
      .png()
      .toFile(content(root, `quessaly/_atlas/images/${id}.png`));
  }
}

/** content-next with a region, route, sound area and child map on tallowford. */
async function cityWorld(): Promise<string> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r18-"));
  tmps.push(root);
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  squareTowns(root);
  edit(
    root,
    "quessaly/_atlas/world.yaml",
    "      - { note: pellam-ferry, x: 300, y: 200, visibility: player }\n",
    [
      "      - { note: pellam-ferry, x: 300, y: 200, visibility: player }",
      "    regions:",
      "      - id: tallow-docks",
      "        name: Tallow Docks",
      "        points: [[20, 20], [120, 20], [120, 90], [20, 90]]",
      "        visibility: player",
      "    routes:",
      "      - id: chandler-lane",
      "        name: Chandler Lane",
      "        waypoints: [[30, 150], [350, 160]]",
      "        visibility: player",
      "    sound:",
      "      - id: tallow-bells",
      "        name: Tallow Bells",
      "        points: [[200, 40], [280, 40], [280, 110]]",
      "        visibility: player",
      "        bed: { src: audio/tallow-bells.ogg }",
      "",
      "  - id: tallowford-vaults",
      "    name: Tallowford Vaults",
      "    width: 200",
      "    height: 100",
      "    visibility: player",
      "    parent: tallowford",
      "    frame: { x: 150, y: 150, width: 80, height: 40, rotation: 0 }",
      "    enterZoom: 2",
      "    layers:",
      "      - { id: base, src: images/tallowford-vaults.png, x: 0, y: 0, width: 200, height: 100 }",
      "    scale: { unitsPerPixel: 0.01, unitLabel: mi }",
      "    zoom: { min: 0, max: 4 }",
      "",
    ].join("\n"),
  );
  for (const c of ["main", "sandbox"]) {
    edit(
      root,
      `_atlas/campaigns/${c}.yaml`,
      "  tallowford:\n    state: open\n",
      "  tallowford:\n    state: open\n  tallowford-vaults:\n    state: open\n",
    );
  }
  await sharp({
    create: { width: 200, height: 100, channels: 4, background: { r: 90, g: 60, b: 30, alpha: 1 } },
  })
    .png()
    .toFile(content(root, "quessaly/_atlas/images/tallowford-vaults.png"));
  // Bytes no other sound has, so the store can be searched for them.
  const bells = tinyOgg("tallow-bells-r18");
  fs.writeFileSync(content(root, "quessaly/_atlas/audio/tallow-bells.ogg"), bells);
  return root;
}

describe("R-18: fog baked per campaign", () => {
  let root: string;
  let original: Buffer;

  beforeAll(async () => {
    root = await cityWorld();
    await addLane(root);
    original = fs.readFileSync(content(root, "quessaly/_atlas/images/oskmark.png"));
    silence();
    const r = await runBuild({ player: true, strict: true }, root);
    vi.restoreAllMocks();
    expect(r, r.error).toMatchObject({ ok: true, exitCode: 0 });
  });

  it("sandbox ships oskmark redacted, never the original; its fog geometry is stripped", async () => {
    const store = storeOf(root, "sandbox");
    const oskmark = mapOf(readAtlas(store), "oskmark");
    expect(oskmark).toBeDefined();
    expect(oskmark!.fog).toEqual({ mapId: "oskmark", enabled: true });
    expect(oskmark!.layers).toHaveLength(1);
    const layer = oskmark!.layers[0];
    expect(layer.src).toMatch(/^atlas\/assets\/maps\/[0-9a-f]{16}\.fog\.png$/);
    const baked = fs.readFileSync(fileOf(store, layer.src));
    expect(baked.equals(original)).toBe(false);
    expect(bytesInDir(store, original)).toBe(false);

    // The east half (x >= 300 on a 600-wide map) is transparent, the west isn't.
    const { data, info } = await sharp(baked)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alphaAt = (mx: number, my: number) => {
      const ix = Math.floor((mx / 600) * info.width);
      const iy = Math.floor((my / 400) * info.height);
      return data[(iy * info.width + ix) * info.channels + 3];
    };
    expect(alphaAt(590, 10)).toBe(0);
    expect(alphaAt(450, 200)).toBe(0);
    expect(alphaAt(100, 200)).toBeGreaterThan(200);
  });

  it("main ships oskmark's original and not sandbox's redacted image", () => {
    const main = storeOf(root, "main");
    const oskmark = mapOf(readAtlas(main), "oskmark");
    expect(oskmark!.fog).toBeUndefined();
    expect(fs.readFileSync(fileOf(main, oskmark!.layers[0].src)).equals(original)).toBe(true);
    const sandboxLayer = mapOf(readAtlas(storeOf(root, "sandbox")), "oskmark")!.layers[0];
    const baked = fs.readFileSync(fileOf(storeOf(root, "sandbox"), sandboxLayer.src));
    expect(bytesInDir(main, baked)).toBe(false);
    expect(walk(main).some((f) => f.endsWith(".fog.png"))).toBe(false);
  });

  it("the pin under sandbox's fog is absent from sandbox's atlas.json and search index, present in main's", () => {
    const pinsOn = (c: string) =>
      readAtlas(storeOf(root, c)).placements.filter(
        (p) => p.entityId === "haskel-thimbleby" && p.mapId === "oskmark",
      );
    expect(pinsOn("sandbox")).toEqual([]);
    expect(pinsOn("main")).toEqual([
      expect.objectContaining({ entityId: "haskel-thimbleby", mapId: "oskmark", x: 450, y: 120 }),
    ]);
    // A search row carries no map or spot (`SearchIndexEntry`), so the pin
    // can't reach players through it: sandbox's row names no map and no spot.
    const hit = (c: string) =>
      (
        readJson(path.join(storeOf(root, c), "search-index.json")) as Record<string, unknown>[]
      ).find((e) => e.id === "haskel-thimbleby")!;
    const ROW_KEYS = [
      "id",
      "title",
      "type",
      "aliases",
      "tags",
      "summary",
      "excerpt",
      "bodyText",
      "dateLabel",
      "dateValue",
      "dateYear",
    ];
    for (const c of ["main", "sandbox"]) {
      for (const k of Object.keys(hit(c))) expect(ROW_KEYS, `${c}: ${k}`).toContain(k);
    }
    expect(JSON.stringify(hit("sandbox"))).not.toMatch(/oskmark|\b450\b/);
  });

  it("the frame-fogged city ships nothing to sandbox", () => {
    const store = storeOf(root, "sandbox");
    const atlas = readAtlas(store);
    expect(atlas.maps.map((m) => m.id)).not.toContain("tallowford");
    expect(atlas.maps.map((m) => m.id)).not.toContain("tallowford-vaults");
    expect(atlas.placements.filter((p) => p.mapId.startsWith("tallowford"))).toEqual([]);
    expect(wordsIn(store, CITY_WORDS)).toEqual([]);
    for (const rel of [
      "quessaly/_atlas/images/tallowford.png",
      "quessaly/_atlas/images/tallowford-vaults.png",
      "quessaly/_atlas/audio/tallow-bells.ogg",
    ]) {
      expect(bytesInDir(store, fs.readFileSync(content(root, rel))), rel).toBe(false);
    }
  });

  it("the city ships in full to main", () => {
    const store = storeOf(root, "main");
    const atlas = readAtlas(store);
    const city = mapOf(atlas, "tallowford");
    expect(city).toBeDefined();
    expect(city!.regions?.map((r) => r.id)).toContain("tallow-docks");
    expect(city!.routes?.map((r) => r.id)).toContain("chandler-lane");
    expect(city!.soundscape?.areas?.filter((a) => !a.regionId)).toHaveLength(1);
    expect(mapOf(atlas, "tallowford-vaults")?.parent).toBe("tallowford");
    expect(atlas.placements.filter((p) => p.mapId === "tallowford").length).toBeGreaterThan(0);
    for (const rel of [
      "quessaly/_atlas/images/tallowford.png",
      "quessaly/_atlas/images/tallowford-vaults.png",
      "quessaly/_atlas/audio/tallow-bells.ogg",
    ]) {
      expect(bytesInDir(store, fs.readFileSync(content(root, rel))), rel).toBe(true);
    }
  });

  it("a map past its parent's edge, over fog further up, ships to main only", () => {
    const [main, sandbox] = ["main", "sandbox"].map((c) => storeOf(root, c));
    const ids = (store: string) => readAtlas(store).maps.map((m) => m.id);
    expect(ids(main)).toEqual(expect.arrayContaining(["wicker-yard", "tinker-lane"]));
    expect(ids(sandbox)).toContain("wicker-yard");
    expect(wordsIn(sandbox, ["tinker-lane", "Tinker Lane"])).toEqual([]);
    const picture = fs.readFileSync(content(root, "quessaly/_atlas/images/tinker-lane.png"));
    expect([main, sandbox].map((store) => bytesInDir(store, picture))).toEqual([true, false]);
  });

  it("what sits on a map past its edge, over fog further up, ships to main only", () => {
    const [main, sandbox] = ["main", "sandbox"].map((c) => storeOf(root, c));
    const yard = mapOf(readAtlas(main), "wicker-yard")!;
    expect(yard.regions?.map((r) => r.id)).toEqual(["kiln-shed"]);
    expect(yard.routes?.map((r) => r.id)).toEqual(["clay-path"]);
    expect(yard.soundscape?.areas).toHaveLength(1);
    const pins = (store: string) =>
      readAtlas(store).placements.filter((p) => p.mapId === "wicker-yard");
    expect(pins(main)).toHaveLength(1);
    expect(pins(sandbox)).toEqual([]);
    expect(wordsIn(sandbox, ["kiln-shed", "Kiln Shed", "clay-path", "Clay Path"])).toEqual([]);
    expect(mapOf(readAtlas(sandbox), "wicker-yard")!.soundscape?.areas ?? []).toEqual([]);
  });

  describe("the fog scan reads sandbox's fog from source", () => {
    const config = () => path.join(root, "atlas.config.json");
    function copyOfSandbox(label: string): { dir: string; atlas: Atlas; save: (a: Atlas) => void } {
      const dir = path.join(root, "scan", label, "atlas");
      fs.cpSync(storeOf(root, "sandbox"), dir, { recursive: true });
      const file = path.join(dir, "atlas.json");
      return {
        dir,
        atlas: JSON.parse(fs.readFileSync(file, "utf8")),
        save: (a) => fs.writeFileSync(file, JSON.stringify(a)),
      };
    }
    const scan = async (dir: string) => {
      silence();
      const code = await checkFogSafety({
        dir,
        config: config(),
        layout: "store",
        campaign: "sandbox",
        publish: true,
      });
      vi.restoreAllMocks();
      return code;
    };

    it("is clean on sandbox's store", async () => {
      expect(await scan(copyOfSandbox("clean").dir)).toBe(0);
    });

    it("a fogged map shipped without its fog marker is 26", async () => {
      const { dir, atlas, save } = copyOfSandbox("no-marker");
      delete mapOf(atlas, "oskmark")!.fog;
      save(atlas);
      expect(await scan(dir)).toBe(26);
    });

    it("the unfogged original in the store, under any name, is 13", async () => {
      const { dir } = copyOfSandbox("original");
      fs.copyFileSync(
        content(root, "quessaly/_atlas/images/oskmark.png"),
        path.join(dir, "assets", "maps", "0123456789abcdef.png"),
      );
      expect(await scan(dir)).toBe(13);
    });

    it("the frame-fogged city's map entry planted back is 15", async () => {
      const { dir, atlas, save } = copyOfSandbox("city");
      const city = mapOf(readAtlas(storeOf(root, "main")), "tallowford")!;
      atlas.maps.push({ ...city, layers: [], regions: [], routes: [], soundscape: undefined });
      save(atlas);
      expect(await scan(dir)).toBe(15);
    });

    it("the frame-fogged city's child map planted back is 15", async () => {
      const { dir, atlas, save } = copyOfSandbox("vaults");
      const vaults = mapOf(readAtlas(storeOf(root, "main")), "tallowford-vaults")!;
      atlas.maps.push({ ...vaults, layers: [] });
      save(atlas);
      expect(await scan(dir)).toBe(15);
    });

    it("a thing past its map's edge planted back over fog further up is 15, a sound 21", async () => {
      const from = readAtlas(storeOf(root, "main"));
      const theirs = mapOf(from, "wicker-yard")!;
      const put: [string, number, (a: Atlas, yard: AtlasMap) => void][] = [
        [
          "pin",
          15,
          (a) => a.placements.push(...from.placements.filter((p) => p.mapId === "wicker-yard")),
        ],
        ["area", 15, (_, yard) => (yard.regions = theirs.regions)],
        ["route", 15, (_, yard) => (yard.routes = theirs.routes)],
        ["sound", 21, (_, yard) => (yard.soundscape = theirs.soundscape)],
      ];
      for (const [what, code, plant] of put) {
        const { dir, atlas, save } = copyOfSandbox(`yard-${what}`);
        plant(atlas, mapOf(atlas, "wicker-yard")!);
        save(atlas);
        expect(await scan(dir), what).toBe(code);
      }
    });

    it("a map over fog further up planted back is 15", async () => {
      const { dir, atlas, save } = copyOfSandbox("lane");
      const lane = mapOf(readAtlas(storeOf(root, "main")), "tinker-lane")!;
      atlas.maps.push({ ...lane, layers: [] });
      save(atlas);
      expect(await scan(dir)).toBe(15);
    });

    it("a pin on the city planted back is 15", async () => {
      const { dir, atlas, save } = copyOfSandbox("city-pin");
      atlas.placements.push({ entityId: "pellam-ferry", mapId: "tallowford", x: 300, y: 200 });
      save(atlas);
      expect(await scan(dir)).toBe(15);
    });

    it("the legacy pair (no campaign) says so in one plain line, and fog maps are still 17", async () => {
      const run = async (dir: string) => {
        silence();
        const code = await checkFogSafety({
          dir,
          config: config(),
          layout: "store",
          publish: true,
        });
        const calls = [console.log, console.warn, console.error].flatMap(
          (fn) => vi.mocked(fn).mock.calls,
        );
        vi.restoreAllMocks();
        return { code, calls };
      };
      // The legacy pair's store names no campaign.
      const legacy = (label: string, change: (a: Atlas) => void = () => {}) => {
        const c = copyOfSandbox(label);
        delete (c.atlas as { campaign?: unknown }).campaign;
        change(c.atlas);
        c.save(c.atlas);
        return c.dir;
      };
      const fogged = await run(legacy("legacy-fogged"));
      expect(fogged.code).toBe(17);
      const args = fogged.calls.flat();
      expect(args.some((a) => a instanceof Error)).toBe(false);
      expect(args.map(String).join("\n")).not.toMatch(/\n\s+at /);
      expect(args.map(String).join("\n")).toMatch(
        /legacy pair: no campaign, fog campaign checks skipped/,
      );

      const open = await run(
        legacy("legacy-open", (atlas) => {
          for (const m of atlas.maps) delete m.fog;
        }),
      );
      expect(open.code).toBe(0);
      expect(open.calls.flat().some((a) => a instanceof Error)).toBe(false);
    });
  });
});

describe("fog on every map of the tree", () => {
  it("bakes each map's own fog into its own picture, and hides what is under it", async () => {
    const root = await cityWorld();
    // In main every map gets fog over its right tenth; Gilda's pin moves under it.
    const yaml = content(root, "_atlas/campaigns/main.yaml");
    const worlds = ["quessaly", "skerrow"].map((w) => content(root, `${w}/_atlas/world.yaml`));
    const sizes = worlds.flatMap((f) =>
      [
        ...fs
          .readFileSync(f, "utf8")
          .matchAll(/^ {2}- id: (\S+)\n.*\n {4}width: (\d+)\n {4}height: (\d+)/gm),
      ].map(([, id, w, h]) => ({ id, w: Number(w), h: Number(h) })),
    );
    let text = fs.readFileSync(yaml, "utf8");
    for (const { id, w, h } of sizes) {
      const lit = `[[[0, 0], [${w * 0.9}, 0], [${w * 0.9}, ${h}], [0, ${h}]]]`;
      const from = `  ${id}:\n    state: open\n`;
      expect(text).toContain(from);
      text = text.replace(from, `  ${id}:\n    state: fogged\n    reveals: ${lit}\n`);
    }
    fs.writeFileSync(yaml, text);
    edit(root, "quessaly/_atlas/world.yaml", "gilda-moth, x: 200", "gilda-moth, x: 390");
    silence();
    const r = await runBuild({ player: true, strict: true, campaign: "main" }, root);
    vi.restoreAllMocks();
    expect(r, r.error).toMatchObject({ ok: true });

    const store = storeOf(root, "main");
    const atlas = readAtlas(store);
    expect(atlas.maps.map((m) => m.id).sort()).toEqual([
      "brindlecross",
      "hookhaven",
      "oskmark",
      "quessaly-world",
      "skerrow-isles",
      "tallowford",
      "tallowford-vaults",
    ]);
    for (const m of atlas.maps) {
      const { data, info } = await sharp(fs.readFileSync(fileOf(store, m.layers[0].src)))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const alpha = (x: number, y: number) =>
        data[(Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4 + 3];
      for (const y of [0.05, 0.5, 0.95]) {
        expect([alpha(0.92, y), alpha(0.98, y)], m.id).toEqual([0, 0]);
        expect([alpha(0.1, y), alpha(0.6, y)], m.id).toEqual([255, 255]);
      }
    }
    const pins = atlas.placements.map((p) => p.entityId);
    expect(pins).not.toContain("gilda-moth");
    expect(pins).toEqual(expect.arrayContaining(["pellam-ferry", "the-tide-warden"]));
  });
});

describe("R-18: a fog that can't be baked fails the build (fail closed)", () => {
  async function failing(change: (root: string) => void | Promise<void>) {
    const root = await cityWorld();
    await change(root);
    silence();
    const r = await runBuild({ player: true, strict: true }, root);
    const logged = [console.log, console.warn, console.error]
      .flatMap((fn) => vi.mocked(fn).mock.calls.flat())
      .map(String)
      .join("\n");
    vi.restoreAllMocks();
    return { root, r, logged };
  }

  it("a rotated layer on a fogged map: exit 1, nothing written", async () => {
    const { root, r, logged } = await failing((root) =>
      edit(
        root,
        "quessaly/_atlas/world.yaml",
        "src: images/oskmark.png, x: 0, y: 0, width: 600, height: 400 }",
        "src: images/oskmark.png, x: 0, y: 0, width: 600, height: 400, rotation: 90 }",
      ),
    );
    expect(r).toMatchObject({ ok: false, exitCode: 1 });
    expect(logged).toMatch(/map "oskmark" layer "base": fog can't be baked/);
    expect(fs.existsSync(path.join(root, ".atlas-campaigns"))).toBe(false);
  });

  it("an open map sharing a fogged map's image: exit 1, nothing written", async () => {
    const { root, r, logged } = await failing((root) =>
      edit(root, "quessaly/_atlas/world.yaml", "images/quessaly-world.png", "images/oskmark.png"),
    );
    expect(r).toMatchObject({ ok: false, exitCode: 1 });
    expect(logged).toMatch(/map "oskmark": its unfogged image would ship/);
    expect(fs.existsSync(path.join(root, ".atlas-campaigns"))).toBe(false);
  });

  it("an open map using a re-encoded copy of a fogged map's image: exit 1, nothing written", async () => {
    const { root, r, logged } = await failing(async (root) => {
      const images = content(root, "quessaly/_atlas/images");
      const original = fs.readFileSync(path.join(images, "oskmark.png"));
      // Same pixels, other bytes: a byte compare alone would let it ship.
      await sharp(original).png({ compressionLevel: 1 }).toFile(path.join(images, "copy.png"));
      expect(fs.readFileSync(path.join(images, "copy.png")).equals(original)).toBe(false);
      edit(root, "quessaly/_atlas/world.yaml", "images/quessaly-world.png", "images/copy.png");
    });
    expect(r).toMatchObject({ ok: false, exitCode: 1 });
    expect(logged).toMatch(/map "oskmark": its unfogged image would ship as .* \(same pixels;/);
    expect(fs.existsSync(path.join(root, ".atlas-campaigns"))).toBe(false);
  });
});

describe("R-18: planMapImages finds a fogged layer's pixels under other bytes", () => {
  it("lets a map whose fog is all cleared ship, though its baked picture is the original", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r18-cleared-"));
    const picture = await sharp({
      create: { width: 40, height: 40, channels: 4, background: "#a1b2c3" },
    })
      .png()
      .toBuffer();
    const whole = [
      [0, 0],
      [40, 0],
      [40, 40],
      [0, 40],
    ];
    const layer = (src: string) => ({ id: "base", src, x: 0, y: 0, width: 40, height: 40 });
    const cleared = {
      id: "f",
      worldId: "w",
      width: 40,
      height: 40,
      layers: [layer("a.png")],
      fog: { mapId: "f", enabled: true, reveals: [whole] },
    };
    fs.writeFileSync(path.join(dir, "a.png"), picture);
    // What the bake writes for it becomes the original itself: byte for byte the same.
    const files = new Map<string, Buffer>();
    await planMapImages([cleared] as never, () => dir, files, []);
    const baked = [...files].find(([rel]) => rel.endsWith(".fog.png"))![1];
    fs.writeFileSync(path.join(dir, "a.png"), baked);
    const errors: string[] = [];
    await planMapImages([cleared] as never, () => dir, new Map(), errors);
    expect(errors).toEqual([]);
    // An open map with that same picture still shows what the fog may hide later: refused.
    const open = { ...cleared, id: "o", fog: undefined };
    await planMapImages([cleared, open] as never, () => dir, new Map(), errors);
    expect(errors.join("\n")).toContain("its unfogged image would ship");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each(["the bake's own bytes", "other bytes"])(
    "refuses a cleared map's copy of a picture another map still fogs (%s)",
    async (kind) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r18-shared-"));
      const layer = { id: "base", src: "a.png", x: 0, y: 0, width: 40, height: 40 };
      const reveals = [
        [
          [0, 0],
          [40, 0],
          [40, 40],
          [0, 40],
        ],
      ];
      const map = (id: string, r: unknown[]) => ({
        id,
        worldId: "w",
        width: 40,
        height: 40,
        layers: [layer],
        fog: { mapId: id, enabled: true, reveals: r },
      });
      const cleared = map("cleared", reveals);
      const png = sharp({ create: { width: 40, height: 40, channels: 4, background: "#a1b2c3" } });
      fs.writeFileSync(path.join(dir, "a.png"), await png.png({ compressionLevel: 1 }).toBuffer());
      if (kind !== "other bytes") {
        const files = new Map<string, Buffer>();
        await planMapImages([cleared] as never, () => dir, files, []);
        const baked = [...files].find(([rel]) => rel.endsWith(".fog.png"))![1];
        fs.writeFileSync(path.join(dir, "a.png"), baked);
      }
      const errors: string[] = [];
      await planMapImages([cleared, map("hidden", [])] as never, () => dir, new Map(), errors);
      expect(errors.join("\n")).toContain('map "hidden": its unfogged image would ship');
      expect(errors.join("\n")).not.toContain('map "cleared"');
      fs.rmSync(dir, { recursive: true, force: true });
    },
  );

  it("checks every layer of a fogged map, even two of the same file size", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r18-layers-"));
    const solid = (r: number) =>
      sharp({ create: { width: 40, height: 40, channels: 3, background: { r, g: 10, b: 10 } } })
        .png()
        .toBuffer();
    const a = await solid(100);
    const b = await solid(200);
    expect(a.length).toBe(b.length); // same size, different pixels
    fs.writeFileSync(path.join(dir, "a.png"), a);
    fs.writeFileSync(path.join(dir, "b.png"), b);
    // b's pixels, other bytes
    await sharp(b).png({ compressionLevel: 1 }).toFile(path.join(dir, "b-copy.png"));
    expect(fs.readFileSync(path.join(dir, "b-copy.png")).equals(b)).toBe(false);
    const layer = (id: string, src: string) => ({ id, src, x: 0, y: 0, width: 40, height: 40 });
    const maps = [
      {
        id: "f",
        worldId: "w",
        width: 40,
        height: 40,
        layers: [layer("one", "a.png"), layer("two", "b.png")],
        fog: { mapId: "f", enabled: true, reveals: [] },
      },
      { id: "o", worldId: "w", width: 40, height: 40, layers: [layer("base", "b-copy.png")] },
    ];
    const errors: string[] = [];
    await planMapImages(maps as never, () => dir, new Map(), errors);
    expect(errors.join("\n")).toMatch(
      /map "f": its unfogged image would ship as .* \(same pixels;/,
    );

    // Under the name the build gives its own baked pictures, too (R-104).
    fs.copyFileSync(path.join(dir, "b-copy.png"), path.join(dir, "b-copy.fog.png"));
    const renamed = [maps[0], { ...maps[1], layers: [layer("base", "b-copy.fog.png")] }];
    const found: string[] = [];
    await planMapImages(renamed as never, () => dir, new Map(), found);
    expect(found.join("\n")).toMatch(
      /its unfogged image would ship as .*\.fog\.png" \(same pixels;/,
    );

    // The same copy with a wrong checksum: its pixels can't be compared, so it doesn't ship.
    const copy = fs.readFileSync(path.join(dir, "b-copy.png"));
    const idat = copy.indexOf("IDAT");
    copy[idat + 4 + copy.readUInt32BE(idat - 4)] ^= 0xff;
    fs.writeFileSync(path.join(dir, "b-copy.png"), copy);
    const damaged: string[] = [];
    await planMapImages(maps as never, () => dir, new Map(), damaged);
    expect(damaged.join("\n")).toContain("is damaged, so it can't be checked");
  });
});
