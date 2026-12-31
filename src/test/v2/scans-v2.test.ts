// @vitest-environment node
/**
 * The publish scans on real v2 output: what only v1 content showed until now.
 * The project (`scanProject.ts`) is built once; each test plants one fault in
 * a copy of a campaign's store or built site, and the scan must exit with that
 * fault's own code. The scans' rules on hand-made JSON are in
 * `artifact-shape`, `check-player-secrets`, `derived-secret-scan` and
 * `playerFiles`; the hidden map, the original's bytes and the missing fog
 * marker are in `campaign-fog`.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { ResolvedConfig } from "vite";
import type { ArtifactLayout } from "../../../scripts/atlas/playerArtifact";
import { run as checkShape } from "../../../scripts/check-artifact-shape";
import {
  deriveSecretsFromVault,
  run as checkDerivedSecrets,
} from "../../../scripts/check-derived-secrets";
import { run as checkFogSafety } from "../../../scripts/check-fog-safety";
import { run as checkPlayerFiles } from "../../../scripts/check-player-files";
import { run as checkPlayerSecrets } from "../../../scripts/check-player-secrets";
import {
  pruneDisallowedFiles,
  prunePlayerFilesPlugin,
} from "../../../scripts/vite-plugin-prune-player-files";
import { decryptSecret, type SecretBlob } from "@/atlas/secrets/secretCrypto";
import { copyOf, KEY, png, scanProject, type Copy, type ScanProject } from "./scanProject";

let p: ScanProject;
beforeAll(async () => {
  p = await scanProject();
}, 60_000);
afterAll(() => p?.remove());
beforeEach(() => {
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
});
afterEach(() => vi.restoreAllMocks());

const LAYOUTS: ArtifactLayout[] = ["store", "built-site"];
type Point = [number, number];
interface Item {
  [key: string]: unknown;
  id: string;
  points: Point[];
}
interface Atlas {
  maps: {
    [key: string]: unknown;
    layers: { src: string; tileSrc?: string }[];
    regions: Item[];
    routes: { [key: string]: unknown; resolvedPoints: Point[] }[];
    soundscape: { areas: Item[] };
    fog: Record<string, unknown>;
  }[];
  entities: { [key: string]: unknown; id: string; body: string; secrets: SecretBlob[] }[];
  placements: { [key: string]: unknown; x: number; y: number }[];
}

const readAtlas = (c: Copy): Atlas =>
  JSON.parse(fs.readFileSync(path.join(c.atlasDir, "atlas.json"), "utf8"));
/** Change the copy's atlas.json. */
function plant(c: Copy, change: (a: Atlas) => void) {
  const atlas = readAtlas(c);
  change(atlas);
  fs.writeFileSync(path.join(c.atlasDir, "atlas.json"), JSON.stringify(atlas));
}
/** Change the first row of the copy's search index. */
function plantRow(c: Copy, row: Record<string, unknown>) {
  const file = path.join(c.atlasDir, "search-index.json");
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  Object.assign(rows[0], row);
  fs.writeFileSync(file, JSON.stringify(rows));
}
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** As the scan registry runs it. */
const scanFog = ({ dir, layout }: Copy, campaign = "main", config = p.config) =>
  checkFogSafety({ dir, layout, campaign, config, publish: true });

describe.each(LAYOUTS)("check-fog-safety on a v2 %s", (layout) => {
  /** The file of the fogged map's one layer. */
  const layerFile = (c: Copy) =>
    path.join(c.atlasDir, readAtlas(c).maps[0].layers[0].src.replace(/^atlas\//, ""));

  it("passes what the build made, fogged and open", async () => {
    expect(await scanFog(copyOf(p, layout))).toBe(0);
    expect(await scanFog(copyOf(p, layout, "other"), "other")).toBe(0);
  });

  it.each(["reveals", "conceals", "featherPx", "color"])("fog.%s left in exits 14", async (key) => {
    const c = copyOf(p, layout);
    plant(c, (a) => (a.maps[0].fog[key] = 1));
    expect(await scanFog(c)).toBe(14);
  });

  it("a layer that isn't a redacted picture exits 13", async () => {
    // Its pixels under other bytes, so only the name says it isn't redacted.
    const plain = copyOf(p, layout);
    const bytes = await sharp(path.join(p.root, "content/vale/_atlas/images/vale.png"))
      .webp({ lossless: true })
      .toBuffer();
    fs.writeFileSync(path.join(plain.atlasDir, "assets/maps/plain.webp"), bytes);
    plant(plain, (a) => (a.maps[0].layers[0].src = "atlas/assets/maps/plain.webp"));
    expect(await scanFog(plain)).toBe(13);
    const tiled = copyOf(p, layout);
    plant(tiled, (a) => (a.maps[0].layers[0].tileSrc = "atlas/tiles/{z}/{x}/{y}.png"));
    expect(await scanFog(tiled)).toBe(13);
  });

  it("the redacted picture itself: opaque in the fog 16, colour under it 27, not there 17", async () => {
    const c = copyOf(p, layout);
    const file = layerFile(c);
    fs.writeFileSync(file, await png({ r: 1, g: 2, b: 3, alpha: 1 }));
    expect(await scanFog(c)).toBe(16);
    fs.writeFileSync(file, await png({ r: 90, g: 90, b: 90, alpha: 0 }));
    expect(await scanFog(c)).toBe(27);
    fs.rmSync(file);
    expect(await scanFog(c)).toBe(17);
  });

  it.each([0.5, 2])("a redacted picture %s times the map's size is read at its own", async (n) => {
    const c = copyOf(p, layout);
    const file = layerFile(c);
    const sized = await sharp(file)
      .resize(200 * n, 200 * n, { kernel: "nearest" })
      .png()
      .toBuffer();
    fs.writeFileSync(file, sized);
    expect(await scanFog(c)).toBe(0);
    // The fog shape at x 20-30, y 100-110, which reaches no corner, left unpainted.
    const input = await sharp(await png({ r: 9, g: 9, b: 9, alpha: 1 }))
      .resize(10 * n, 10 * n)
      .toBuffer();
    fs.writeFileSync(
      file,
      await sharp(sized)
        .composite([{ input, left: 20 * n, top: 100 * n }])
        .png()
        .toBuffer(),
    );
    expect(await scanFog(c)).toBe(16);
  });

  it("source that can't be read exits 17, also when no map ships as fogged", async () => {
    const src = await scanProject({ build: false });
    try {
      // Without its fog marker, main's map looks like any open one.
      const unmarked = copyOf(p, layout);
      plant(unmarked, (a) => delete (a.maps[0] as Partial<Atlas["maps"][0]>).fog);
      // Each in turn, undone after: a missing file or a broken one.
      const without = async (rel: string, broken?: string) => {
        const file = path.join(src.root, rel);
        fs.renameSync(file, `${file}.away`);
        if (broken !== undefined) fs.writeFileSync(file, broken);
        const code = await scanFog(unmarked, "main", src.config);
        fs.rmSync(file, { force: true });
        fs.renameSync(`${file}.away`, file);
        return code;
      };
      expect(await scanFog(unmarked, "main", src.config)).toBe(26);
      const codes: Record<string, number> = {};
      for (const rel of [
        "atlas.config.json",
        "content",
        "content/_atlas/atlas.yaml",
        "content/_atlas/campaigns/main.yaml",
        "content/vale/_atlas/world.yaml",
      ]) {
        codes[`${rel} missing`] = await without(rel);
        if (rel !== "content") codes[`${rel} broken`] = await without(rel, "maps: [unclosed");
      }
      expect(Object.entries(codes).filter(([, code]) => code !== 17)).toEqual([]);
      expect(Object.keys(codes)).toHaveLength(9);
      // The fogged map's original can't be looked for without its bytes.
      fs.rmSync(path.join(src.root, "content/vale/_atlas/images/vale.png"));
      expect(await scanFog(copyOf(p, layout), "main", src.config)).toBe(17);
    } finally {
      src.remove();
    }
  });
});

describe("check-fog-safety on a built v2 site", () => {
  it("a site without its atlas.json exits 17, also with one a folder too high", async () => {
    const c = copyOf(p, "built-site");
    fs.renameSync(path.join(c.atlasDir, "atlas.json"), path.join(c.dir, "atlas.json"));
    expect(await scanFog(c)).toBe(17);
    expect(checkPlayerSecrets({ dir: c.dir, layout: c.layout })).not.toBe(0);
    fs.rmSync(path.join(c.dir, "atlas.json"));
    expect(await scanFog(c)).toBe(17);
  });

  const GAP = "the fog between two lit strips, every corner lit";
  const ISLAND = "a fog shape inside a lit area, every corner lit";
  it.each<[string, number, (a: Atlas) => void]>([
    ["a pin in the open fog", 15, (a) => Object.assign(a.placements[0], { x: 100, y: 60 })],
    ["a pin on a fog shape", 15, (a) => Object.assign(a.placements[0], { x: 25, y: 105 })],
    [`an area over ${GAP}`, 15, (a) => (a.maps[0].regions[0].points = box(40, 30, 160, 60))],
    [`an area over ${ISLAND}`, 15, (a) => (a.maps[0].regions[0].points = box(10, 90, 40, 120))],
    [
      `a route over ${GAP}`,
      15,
      (a) => {
        a.maps[0].routes[0].resolvedPoints = [
          [40, 60],
          [160, 60],
        ];
      },
    ],
    [
      `a route over ${ISLAND}`,
      15,
      (a) => {
        a.maps[0].routes[0].resolvedPoints = [
          [10, 105],
          [40, 105],
        ];
      },
    ],
    [
      `a sound over ${GAP}`,
      21,
      (a) => (a.maps[0].soundscape.areas[0].points = box(40, 30, 160, 60)),
    ],
    [
      `a sound over ${ISLAND}`,
      21,
      (a) => (a.maps[0].soundscape.areas[0].points = box(10, 90, 40, 120)),
    ],
  ])("%s exits %i, and passes where the campaign has no fog", async (_what, code, change) => {
    const fogged = copyOf(p, "built-site");
    plant(fogged, change);
    expect(await scanFog(fogged)).toBe(code);
    const open = copyOf(p, "built-site", "other");
    plant(open, change);
    expect(await scanFog(open, "other")).toBe(0);
  });

  // The border of a lit part belongs to it; what is wholly off the map never ships.
  it.each<[string, number, number, number]>([
    ["up to the lit left edge", 0, 20, 0],
    ["past the lit left edge", -4, 20, 0],
    ["up to the lit right edge", 180, 200, 0],
    ["wholly off the map", 210, 230, 15],
  ])("an area and a route %s", async (_what, x0, x1, code) => {
    const c = copyOf(p, "built-site");
    plant(c, (a) => {
      a.maps[0].regions[0].points = box(x0, 30, x1, 60);
      a.maps[0].routes[0].resolvedPoints = [
        [x0, 40],
        [x1, 40],
      ];
    });
    expect(await scanFog(c)).toBe(code);
  });

  it.each([
    ["on the lit edge", 0, 0],
    ["just off it", -4, 15],
  ])("a pin %s", async (_what, x, code) => {
    const c = copyOf(p, "built-site");
    plant(c, (a) => Object.assign(a.placements[0], { x, y: 60 }));
    expect(await scanFog(c)).toBe(code);
  });

  it("any picture beside the redacted one exits 13", async () => {
    const c = copyOf(p, "built-site");
    const { src } = readAtlas(c).maps[0].layers[0];
    const base = path.join(c.dir, src.replace(/\.fog\.png$/, ""));
    for (const ext of [".png", ".webp", ".jpg"]) {
      fs.writeFileSync(base + ext, "not the original's bytes");
      expect(await scanFog(c), ext).toBe(13);
      fs.rmSync(base + ext);
    }
  });
});

describe("check-derived-secrets reads the hidden names of a v2 vault", () => {
  // Without the must-not-ship file, so only what the vault itself says counts.
  const scan = (c: Copy) => checkDerivedSecrets({ dir: c.dir, config: p.config });

  it.each(LAYOUTS)("passes both campaigns' %s, and the word README", (layout) => {
    for (const campaign of ["main", "other"]) {
      const c = copyOf(p, layout, campaign);
      plant(c, (a) => (a.entities[0].body += " See the README."));
      expect(scan(c), campaign).toBe(0);
    }
  });

  it.each([
    ["a dm note's title", "Umberfell Pact"],
    ["its alias, in any case", "the quiet oath"],
    ["its id", "oath-of-nine"],
    ["a hidden note's title, its hyphen typed as a space", "Brae Holm Rift"],
    ["a note with no visibility", "Corbel Marsh"],
    ["a note with publish: false", "Thessaly Vane"],
    ["a note in _dm/ tagged player", "Sorrel Undercroft"],
    ["an untitled draft, by the title the build gives it", "Ninth Stair"],
  ])("exits 12 on %s", (_what, name) => {
    const c = copyOf(p, "built-site");
    plant(c, (a) => (a.entities[0].body += ` They whisper of ${name}.`));
    expect(scan(c)).toBe(12);
  });
});

describe("check-derived-secrets and the notes of a v2 vault", () => {
  const vault = async (files: Record<string, string>) => scanProject({ build: false, files });

  // Read by its file name instead, its title would go unguarded.
  it("stops on a note whose head can't be read", async () => {
    const v = await vault({ "content/vale/_dm/bad.md": "---x\ntitle: Gloam Cellar\n---\ny\n" });
    try {
      expect(() => deriveSecretsFromVault(v.config)).toThrow(/bad\.md/);
      // The scan ends without passing: its command exits with a failure.
      const dir = copyOf(p, "built-site").dir;
      expect(() => checkDerivedSecrets({ dir, config: v.config })).toThrow(/bad\.md/);
    } finally {
      v.remove();
    }
  });

  it("guards a hidden note titled Readme, not the folder's own README", async () => {
    const names = async (files: Record<string, string>) => {
      const v = await vault(files);
      try {
        return deriveSecretsFromVault(v.config).map((s) => s.name.toLowerCase());
      } finally {
        v.remove();
      }
    };
    expect(await names({})).not.toContain("readme");
    const own = "---\ntitle: Readme\natlas:\n  visibility: dm\n---\nx\n";
    expect(await names({ "content/vale/notes.md": own })).toContain("readme");
  });
});

describe("check-derived-secrets with the must-not-ship file of a v2 store", () => {
  const mustNotShip = () => path.join(p.store("main"), "..", "must-not-ship.json");
  const scan = (c: Copy, file = mustNotShip()) =>
    checkDerivedSecrets({ dir: c.dir, config: p.config, mustNotShip: file });

  it.each(LAYOUTS)("passes main's %s as built, and stops on another campaign's", (layout) => {
    expect(scan(copyOf(p, layout))).toBe(0);
    expect(scan(copyOf(p, layout, "other"))).toBe(12);
  });

  it.each<[string, (a: Atlas) => void]>([
    ["in a campaign field", (a) => (a.entities[0].campaignId = "other")],
    ["as a key of a per-campaign map", (a) => (a.maps[0].visibility = { other: "open" })],
  ])("exits 12 on another campaign's id %s, not on the word in a note", (_what, change) => {
    const c = copyOf(p, "store");
    plant(c, (a) => (a.entities[0].body += " The other road."));
    expect(scan(c)).toBe(0);
    plant(c, change);
    expect(scan(c)).toBe(12);
  });

  it.each([
    ["a markdown picture", (src: string) => `![x](${src})`],
    ["an unquoted HTML attribute", (src: string) => `<img src=${src}>`],
    ["a longer path", (src: string) => `/atlas/assets/${src}`],
  ])("exits 12 on a hidden picture's path in %s", (_what, wrap) => {
    const file = path.join(p.root, "with-path.json");
    const own = JSON.parse(fs.readFileSync(mustNotShip(), "utf8"));
    const src = "images/kiln-stair.png";
    fs.writeFileSync(file, JSON.stringify({ ...own, paths: [...own.paths, src] }));
    const c = copyOf(p, "store");
    expect(scan(c, file)).toBe(0);
    plant(c, (a) => (a.entities[0].body += ` ${wrap(src)}`));
    expect(scan(c, file)).toBe(12);
  });

  it.each([
    ["is missing", undefined],
    ["is not JSON", "{"],
    ["lacks its lists", '{"campaign":"main"}'],
  ])("exits 1 when that file %s", (_what, text) => {
    const file = path.join(p.root, "broken-must-not-ship.json");
    fs.rmSync(file, { force: true });
    if (text !== undefined) fs.writeFileSync(file, text);
    expect(scan(copyOf(p, "store"), file)).toBe(1);
  });
});

describe("check-artifact-shape on a v2 store", () => {
  const scan = (c: Copy) => checkShape({ atlasJsonPath: path.join(c.atlasDir, "atlas.json") });

  it("passes both campaigns", () => {
    expect(scan(copyOf(p, "store"))).toBe(0);
    expect(scan(copyOf(p, "store", "other"))).toBe(0);
  });

  it.each<[string, (a: Atlas) => void]>([
    ["a dm note", (a) => (a.entities[0].visibility = "dm")],
    ["a pin with no visibility", (a) => delete a.placements[0].visibility],
    ["a dm area", (a) => (a.maps[0].regions[0].visibility = "dm")],
    ["a dm route", (a) => (a.maps[0].routes[0].visibility = "dm")],
    ["a sound with no visibility", (a) => delete a.maps[0].soundscape.areas[0].visibility],
    ["a sound's own id", (a) => (a.maps[0].soundscape.areas[0].id = "mill-wheel")],
    ["a sound's name", (a) => (a.maps[0].soundscape.areas[0].name = "Mill Wheel")],
    ["a source path", (a) => (a.entities[0].sourcePath = "content/vale/tollhouse.md")],
    ["frontmatter", (a) => (a.entities[0].frontmatter = { cr: 9 })],
    ["the DM's half of a profile", (a) => (a.entities[0].profile = { dm: { goal: "x" } })],
    ["a DM block in a note", (a) => (a.entities[0].body += "%% the keeper lies %%")],
    [
      "a DM block in a field no rule names",
      (a) => Object.assign(a, { campaign: { id: "main", name: "Candle %% lies %% Walk" } }),
    ],
  ])("exits 11 on %s", (_what, change) => {
    const c = copyOf(p, "store");
    plant(c, change);
    expect(scan(c)).toBe(11);
  });

  it("exits 11 on a DM block in the search index", () => {
    const c = copyOf(p, "store");
    plantRow(c, { bodyText: "Carts stop here. %% the keeper lies %%" });
    expect(scan(c)).toBe(11);
  });
});

describe("a v2 note's locked secrets", () => {
  const ledger = "the keeper forged the toll rolls";
  const ring = "that ring was your sister's";

  it("ship locked, each opened only by its own password or key", async () => {
    for (const campaign of ["main", "other"]) {
      const [byWord, byKey] = readAtlas(copyOf(p, "store", campaign)).entities[0].secrets;
      expect(await decryptSecret(byWord, "three brass nails")).toBe(ledger);
      expect(await decryptSecret(byKey, KEY)).toBe(ring);
    }
  });

  it("leave no text, password, key or marker in any file the build wrote, or in what it said", () => {
    const stores = path.join(p.root, ".atlas-campaigns");
    const files = fs
      .readdirSync(stores, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => fs.readFileSync(path.join(e.parentPath, e.name), "latin1"));
    expect(files.length).toBeGreaterThan(8);
    for (const secret of [ledger, ring, "three brass nails", KEY, "{{secret:", "Wren"]) {
      expect(files.filter((t) => t.includes(secret)).length, secret).toBe(0);
      expect(p.log, secret).not.toContain(secret);
    }
  });

  it.each(LAYOUTS)("check-player-secrets on a %s: 0 as built, 13 on one that opens", (layout) => {
    const scan = (c: Copy) => checkPlayerSecrets({ dir: c.dir, layout });
    expect(scan(copyOf(p, layout))).toBe(0);
    for (const field of ["reveal", "password", "for"]) {
      const c = copyOf(p, layout);
      plant(c, (a) => Object.assign(a.entities[0].secrets[1], { [field]: "x" }));
      expect(scan(c), field).toBe(13);
    }
    const body = copyOf(p, layout);
    plant(body, (a) => (a.entities[0].body += "{{secret:ledger}}"));
    expect(scan(body)).toBe(13);
    const row = copyOf(p, layout);
    plantRow(row, { excerpt: "{{secret:ledger}}" });
    expect(scan(row)).toBe(13);
  });
});

describe("the files of a built v2 site", () => {
  const filesIn = (dir: string) =>
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
      .sort();
  /** What a DM's folder could leave in a site, by its path in the `atlas/` dir. */
  const STRAY: Record<string, string> = {
    "must-not-ship.json": "{}",
    "_atlas/atlas.yaml": "schemaVersion: 2",
    "_atlas/campaigns/main.yaml": "id: main",
    "assets/maps/world.yaml": "maps: []",
    "umberfell.md": "# DM only",
    ".last-published.json": "{}",
    "revealed.json": '{"ids":["oath-of-nine"]}',
    "assets/audio/manifest.json": '["mill-wheel.ogg"]',
    "assets/audio/mill-wheel.ogg": "x",
    "assets/audio/deadbeef.ogg": "x",
  };
  const put = (c: Copy, rel: string) => {
    fs.mkdirSync(path.dirname(path.join(c.atlasDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(c.atlasDir, rel), STRAY[rel]);
  };

  it("check-player-files passes the site as built and exits 18 on each stray file", () => {
    expect(checkPlayerFiles({ dir: copyOf(p, "built-site").dir })).toBe(0);
    const missed = Object.keys(STRAY).filter((rel) => {
      const c = copyOf(p, "built-site");
      put(c, rel);
      return checkPlayerFiles({ dir: c.dir }) !== 18;
    });
    expect(missed).toEqual([]);
  });

  it("the site build drops them, and pictures nothing shows, and keeps the whole store", () => {
    const c = copyOf(p, "built-site");
    for (const rel of Object.keys(STRAY)) put(c, rel);
    fs.writeFileSync(path.join(c.atlasDir, "assets/maps/0123456789abcdef.png"), "x");
    const plugin = prunePlayerFilesPlugin();
    (plugin.configResolved as (config: unknown) => void)({
      root: p.root,
      build: { outDir: path.relative(p.root, c.dir) },
      logger: { info: () => {} } as unknown as ResolvedConfig["logger"],
    });
    (plugin.closeBundle as () => void)();
    // The stray list of new things lies over the build's own, so it goes too.
    const own = filesIn(p.store("main"));
    expect(own).toContain("revealed.json");
    expect(filesIn(c.atlasDir)).toEqual(own.filter((f) => f !== "revealed.json"));

    // The build's own list stays, also when it is empty.
    const clean = copyOf(p, "built-site");
    expect(pruneDisallowedFiles(clean.atlasDir)).toEqual([]);
    expect(filesIn(clean.atlasDir)).toEqual(own);
  });
});
