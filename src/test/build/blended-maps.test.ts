// @vitest-environment node
/**
 * R-122: maps that blend into one sea, in the player build, the first way (engine 1;
 * engine 2 has `soft-sea.test.ts`). A temp copy of the
 * test world gets drawn pictures and recipes: `quessaly-world` lies on the
 * ocean in both campaigns, `oskmark` is inside it and fogged in `sandbox`, and
 * `skerrow-isles` ships to `main` only.
 *
 * The safety tests of ADR-0009 are here: a hidden map, and pixels under fog,
 * change nothing that ships.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { MapBlender } from "../../../scripts/atlas/build/blendMaps";
import { planMapImages } from "../../../scripts/atlas/build/campaignStore";
import { KEPT_DIR, keptResults } from "../../../scripts/atlas/build/keptResults";
import { run as checkFogSafety } from "../../../scripts/check-fog-safety";
import { run as checkIsolation } from "../../../scripts/check-campaign-isolation";
import { run as checkImagePrivacy } from "../../../scripts/check-image-privacy";
import { SMALL_MAP_SIDES, SMALL_MAP_WEBP_OPTIONS } from "../../atlas/assets/imageEncoding";
import type { AtlasProject, MapDocument } from "../../atlas/content/schema";
import { drawnMap, PLATE } from "../helpers/drawnMap";
import { squareTowns } from "../helpers/squareTowns";

const REPO = path.resolve(__dirname, "../../..");
const RECIPE = `blend: { engine: 1, leaveOut: [${JSON.stringify(PLATE)}] }`;
const CAMPAIGNS = ["main", "sandbox"] as const;

const roots: string[] = [];
const quietly = async <T>(run: () => T | Promise<T>): Promise<T> => {
  for (const k of ["log", "warn", "error"] as const) {
    vi.spyOn(console, k).mockImplementation(() => {});
  }
  try {
    return await run();
  } finally {
    vi.restoreAllMocks();
  }
};
afterEach(() => vi.restoreAllMocks());
afterAll(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

const edit = (root: string, rel: string, from: string | RegExp, to: string) => {
  const f = path.join(root, "content-next", rel);
  const text = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
  const next = text.replace(from, to);
  expect(next, `${rel}: ${from}`).not.toBe(text);
  fs.writeFileSync(f, next);
};
const picture = (root: string, world: string, name: string, bytes: Buffer) =>
  fs.writeFileSync(path.join(root, "content-next", world, "_atlas/images", name), bytes);

let world: Buffer, isles: Buffer, inner: Buffer;
/** A copy of the test world with drawn pictures; `blend` names those that get a recipe. */
function project(blend: string[], keptFrom?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r122-"));
  roots.push(root);
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  squareTowns(root);
  if (keptFrom) fs.cpSync(path.join(keptFrom, KEPT_DIR), path.join(root, KEPT_DIR), { recursive: true }); // prettier-ignore
  picture(root, "quessaly", "quessaly-world.png", world);
  picture(root, "quessaly", "oskmark.png", inner);
  picture(root, "skerrow", "skerrow-isles.png", isles);
  for (const id of blend) {
    const of = id === "skerrow-isles" ? "skerrow" : "quessaly";
    edit(root, `${of}/_atlas/world.yaml`, new RegExp(`(src: images/${id}\\.png, [^}]*?) }`), `$1, ${RECIPE} }`); // prettier-ignore
  }
  return root;
}
const build = async (root: string) => {
  const r = await quietly(() => runBuild({ player: true, strict: true }, root));
  expect(r, r.error).toMatchObject({ ok: true });
};
const store = (root: string, c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const atlasOf = (root: string, c: string) =>
  JSON.parse(fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8")) as AtlasProject;
const mapOf = (root: string, c: string, id: string) =>
  atlasOf(root, c).maps.find((m) => m.id === id)!;
const file = (root: string, c: string, src: string) =>
  path.join(store(root, c), src.replace(/^atlas\//, ""));
const rgba = (bytes: Buffer | string) => sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); // prettier-ignore

/** Every file of a campaign's store, but for the time of the build. */
function shipped(root: string, c: string): Record<string, string> {
  const dir = store(root, c);
  const out: Record<string, string> = {};
  for (const rel of fs.readdirSync(dir, { recursive: true }) as string[]) {
    if (!fs.statSync(path.join(dir, rel)).isFile()) continue;
    const bytes = fs.readFileSync(path.join(dir, rel));
    out[rel] = /\.json$/.test(rel)
      ? bytes.toString("utf8").replace(/"(version|publishedAt)":"[^"]*"/g, "")
      : bytes.toString("base64");
  }
  return out;
}

const ALL = ["quessaly-world", "oskmark", "skerrow-isles"];
let root: string;
beforeAll(async () => {
  world = await drawnMap({ width: 600, height: 400 });
  inner = await drawnMap({ width: 600, height: 400, sea: "#1c5c50" });
  isles = await drawnMap({ width: 500, height: 500, sea: "#40306c" });
  root = project(ALL);
  await build(root);
}, 120_000);

describe("what ships", () => {
  it("the picture blended, clear at its edge, with its place unchanged", async () => {
    const [layer] = mapOf(root, "main", "quessaly-world").layers;
    expect(layer).toMatchObject({ blended: true, x: 0, y: 0, width: 600, height: 400 });
    expect(layer.src).toMatch(/^atlas\/assets\/maps\/[0-9a-f]{16}\.webp$/);
    const { data, info } = await rgba(file(root, "main", layer.src));
    expect(info).toMatchObject({ width: 600, height: 400 });
    expect([...data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    const was = (await rgba(world)).data;
    const middle = (200 * 600 + 300) * 4;
    expect(data.subarray(middle, middle + 4)).toEqual(was.subarray(middle, middle + 4));
    // Lossless: what shows nothing has no colour in the file either.
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0 && (data[i] || data[i + 1] || data[i + 2])) expect.fail(`at ${i / 4}`);
    }
  });

  it("the sea's colour for the ocean and for each such map, and for no other", () => {
    const atlas = atlasOf(root, "main");
    expect(atlas.ocean!.color).toMatch(/^#[0-9a-f]{6}$/);
    const tints = [atlas.ocean!.tint, ...atlas.maps.map((m) => m.tint)];
    for (const t of tints) if (t) expect(fs.existsSync(file(root, "main", t.src))).toBe(true);
    expect(atlas.maps.filter((m) => m.tint).map((m) => m.id).sort()).toEqual([...ALL].sort()); // prettier-ignore
    expect(mapOf(root, "main", "oskmark").oceanColor).toBe("#1c5c50");
    // Round quessaly-world (200, 300, twice its size) and skerrow-isles.
    const t = atlas.ocean!.tint!;
    expect(t.x).toBeLessThan(200);
    expect(t.x + t.width).toBeGreaterThan(2700);
  });

  it("without a recipe nothing of it", async () => {
    const plain = project([]);
    await build(plain);
    for (const c of CAMPAIGNS) {
      const text = fs.readFileSync(path.join(store(plain, c), "atlas.json"), "utf8");
      expect(text).not.toMatch(/"(blended|tint|color)":/);
      expect(atlasOf(plain, c).ocean).toEqual({
        width: 3000,
        height: 2000,
        sea: "default",
        onOcean: atlasOf(root, c).ocean!.onOcean,
      });
    }
    expect(fs.existsSync(path.join(plain, KEPT_DIR))).toBe(false);
  }, 60_000);

  it("a colour the DM chose, and the map's own", async () => {
    const r = project(ALL, root);
    edit(r, "_atlas/atlas.yaml", "sea: default", 'sea: default\n  color: "#102030"');
    edit(r, "quessaly/_atlas/world.yaml", "    height: 400", '    height: 400\n    oceanColor: "#203040"'); // prettier-ignore
    await build(r);
    expect(atlasOf(r, "main").ocean!.color).toBe("#102030");
    expect(atlasOf(r, "main").ocean!.colorFromMaps).toBeUndefined();
    expect(mapOf(r, "main", "quessaly-world").oceanColor).toBe("#203040");
    expect(mapOf(r, "main", "oskmark").oceanColor).toBe("#102030");
  }, 60_000);
});

describe("player safety (ADR-0009)", () => {
  it("the output with a hidden map is byte for byte the output without it", async () => {
    // skerrow-isles is hidden from sandbox. Take its whole world away.
    const without = project(["quessaly-world", "oskmark"]);
    fs.rmSync(path.join(without, "content-next/skerrow"), { recursive: true });
    edit(without, "_atlas/atlas.yaml", "  - skerrow\n", "");
    edit(without, "_atlas/atlas.yaml", /.*map: skerrow-isles.*\n/, "");
    edit(without, "_atlas/campaigns/sandbox.yaml", "  hookhaven:\n    state: open\n", "");
    edit(without, "_atlas/campaigns/main.yaml", / {2}(skerrow-isles|hookhaven):\n {4}state: open\n/g, ""); // prettier-ignore
    await build(without);
    const [a, b] = [shipped(root, "sandbox"), shipped(without, "sandbox")];
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    for (const rel of Object.keys(a)) expect(a[rel] === b[rel], rel).toBe(true);
    // The test can fail: main gets the map, and its sea is another.
    expect(atlasOf(root, "main").ocean!.color).not.toBe(atlasOf(root, "sandbox").ocean!.color);
  }, 60_000);

  it("changing pixels under fog changes nothing that ships", async () => {
    // oskmark in sandbox: lit where x < 300.
    const other = project(ALL, root);
    const { data, info } = await rgba(inner);
    for (let y = 0; y < 400; y++) {
      for (let x = 301; x < 600; x++)
        data.set([(x * 7) % 256, y % 256, 255, 255], (y * 600 + x) * 4);
    }
    const changed = await sharp(data, { raw: info }).png().toBuffer();
    picture(other, "quessaly", "oskmark.png", changed);
    await build(other);
    const [a, b] = [shipped(root, "sandbox"), shipped(other, "sandbox")];
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    for (const rel of Object.keys(a)) expect(a[rel] === b[rel], rel).toBe(true);
    const main = (r: string) => mapOf(r, "main", "oskmark").layers[0].src;
    expect(main(other)).not.toBe(main(root));
  }, 60_000);

  it("a fogged picture is blended as a PNG the scans read, and they are clean", async () => {
    const [layer] = mapOf(root, "sandbox", "oskmark").layers;
    expect(layer.src).toMatch(/\.fog\.png$/);
    expect(layer.blended).toBe(true);
    const config = path.join(root, "atlas.config.json");
    for (const c of CAMPAIGNS) {
      const dir = store(root, c);
      await quietly(async () => {
        expect(await checkFogSafety({ dir, config, layout: "store", campaign: c, publish: true })).toBe(0); // prettier-ignore
        expect(await checkImagePrivacy({ dir, config, campaign: c })).toBe(0);
        expect(
          checkIsolation({
            dir,
            config,
            mustNotShip: path.join(path.dirname(dir), "must-not-ship.json"),
          }),
        ).toBe(0);
      });
    }
  }, 60_000);

  it("the fog scan stops a blended picture with something under the fog", async () => {
    const copy = path.join(root, "broken");
    fs.cpSync(store(root, "sandbox"), copy, { recursive: true });
    const at = path.join(copy, mapOf(root, "sandbox", "oskmark").layers[0].src.slice(6));
    const { data, info } = await rgba(at);
    const scan = () =>
      quietly(() =>
        checkFogSafety({
          dir: copy,
          config: path.join(root, "atlas.config.json"),
          layout: "store",
          campaign: "sandbox",
          publish: true,
        }),
      );
    const spot = (200 * 600 + 450) * 4;
    data[spot + 3] = 1;
    await sharp(data, { raw: info }).png().toFile(at);
    expect(await scan()).toBe(16);
    data[spot + 3] = 0;
    data[spot] = 9;
    await sharp(data, { raw: info }).png().toFile(at);
    expect(await scan()).toBe(27);
  });

  it("an open map can't ship a fogged map's picture by blending it", async () => {
    const r = project(ALL, root);
    // Other bytes, the same pixels.
    picture(r, "quessaly", "quessaly-world.png", await sharp(inner).png({ compressionLevel: 1 }).toBuffer()); // prettier-ignore
    let said = "";
    for (const k of ["log", "warn", "error"] as const)
      vi.spyOn(console, k).mockImplementation((...a) => void (said += `${a.join(" ")}\n`));
    expect(await runBuild({ player: true, strict: true }, r)).toMatchObject({ ok: false });
    expect(said).toMatch(/map "oskmark": its unfogged image would ship as .* \(same pixels;/);
  }, 60_000);

  it("and the fog scan finds it if the build ever did", async () => {
    const r = project(ALL, root);
    await build(r);
    picture(r, "quessaly", "quessaly-world.png", inner);
    const found = await quietly(() =>
      checkFogSafety({
        dir: store(r, "sandbox"),
        config: path.join(r, "atlas.config.json"),
        layout: "store",
        campaign: "sandbox",
        publish: true,
      }),
    );
    expect(found).toBe(13);
  }, 60_000);
});

describe("results kept between builds", () => {
  it("a second build uses them and ships the same; a damaged one is made again", async () => {
    const r = project(ALL, root);
    const dir = path.join(r, KEPT_DIR);
    const entries = fs.readdirSync(dir);
    expect(entries.length).toBeGreaterThan(3);
    await build(r);
    expect(fs.readdirSync(dir).sort()).toEqual([...entries].sort());
    for (const name of entries) {
      const bytes = fs.readFileSync(path.join(dir, name));
      bytes[bytes.length - 1] ^= 0xff;
      fs.writeFileSync(path.join(dir, name), bytes);
    }
    await build(r);
    for (const c of CAMPAIGNS) expect(shipped(r, c)).toEqual(shipped(root, c));
  }, 60_000);

  it("drops what no build used for a month", () => {
    const dir = path.join(root, "old");
    fs.mkdirSync(dir);
    for (const name of ["old.bin", "new.bin"]) fs.writeFileSync(path.join(dir, name), "x");
    fs.utimesSync(path.join(dir, "old.bin"), new Date(0), new Date(0));
    keptResults(dir);
    expect(fs.readdirSync(dir)).toEqual(["new.bin"]);
  });

  it("and the oldest, when together they are too large", () => {
    const dir = path.join(root, "large");
    fs.mkdirSync(dir);
    const now = Date.now() / 1000;
    for (const [i, name] of ["b.bin", "a.bin", "c.bin", "d.bin"].entries()) {
      fs.writeFileSync(path.join(dir, name), Buffer.alloc(100));
      fs.utimesSync(path.join(dir, name), now - 100 + i, now - 100 + i);
    }
    // One that can't be read is left alone.
    fs.symlinkSync("loop.bin", path.join(dir, "loop.bin"));
    keptResults(dir, 250);
    expect(fs.readdirSync(dir).sort()).toEqual(["c.bin", "d.bin", "loop.bin"]);
  });
});

it.each([
  [2600, 1950, SMALL_MAP_SIDES.large],
  [1448, 1086, SMALL_MAP_SIDES.usual],
])(
  "the small copy of a blended picture is blended too, open and fogged: %i x %i",
  async (w, h, side) => {
    const dir = path.join(root, `big-${w}`);
    fs.mkdirSync(dir);
    // Grain, so that it is heavy, as painted art is.
    const { data } = await rgba(await drawnMap({ width: w, height: h }));
    let seed = 5;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      if (i % 4 !== 3) data[i] = Math.min(255, data[i] + (seed & 15));
    }
    await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 1 }).toFile(path.join(dir, "big.png")); // prettier-ignore
    const layer = {
      id: "base",
      src: "big.png",
      x: 0,
      y: 0,
      width: 100,
      height: 75,
      blend: { engine: 1 },
    };
    const map = (id: string) => ({ id, worldId: "w", width: 100, height: 75, layers: [layer] });
    const reveals = [[[0, 0], [50, 0], [50, 75], [0, 75]]]; // prettier-ignore
    const maps = [
      { ...map("fogged"), fog: { mapId: "fogged", enabled: true, reveals } },
      // Not the fogged map's picture: only its own copy may look like it.
      { ...map("open"), layers: [{ ...layer, src: "open.png" }] },
    ];
    data[0] ^= 1;
    await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 1 }).toFile(path.join(dir, "open.png")); // prettier-ignore
    const files = new Map<string, Buffer>();
    const errors: string[] = [];
    const model = { ocean: null, worlds: [{ maps }] };
    const blender = new MapBlender(model as never, keptResults(path.join(dir, "kept")));
    const out: MapDocument[] = await planMapImages(maps as never, () => dir, files, errors, undefined, blender); // prettier-ignore
    expect(errors).toEqual([]);
    for (const m of out) {
      const small = files.get(m.layers[0].small!.slice("atlas/".length))!;
      const p = await rgba(small);
      expect(p.info.width).toBe(side);
      const alpha = (x: number, y: number) => p.data[(Math.round(y * p.info.height) * p.info.width + Math.round(x * p.info.width)) * 4 + 3]; // prettier-ignore
      expect(alpha(0.02, 0.5), m.id).toBe(0);
      expect(alpha(0.45, 0.55), m.id).toBe(255);
      expect(alpha(0.55, 0.55), m.id).toBe(m.id === "open" ? 255 : 0);
      if (m.id === "fogged") continue;
      // Its soft edge is the whole picture's, so nothing shows where one takes over from the other.
      const whole = files.get(m.layers[0].src.slice("atlas/".length))!;
      const shrunk = await rgba(await sharp(whole).resize(side).png().toBuffer());
      let soft = 0;
      let off = 0;
      for (let i = 3; i < p.data.length; i += 4) {
        if (p.data[i] > 0 && p.data[i] < 255) soft++;
        off = Math.max(off, Math.abs(p.data[i] - shrunk.data[i]));
      }
      expect(soft).toBeGreaterThan(1000);
      expect(off).toBeLessThanOrEqual(1);
    }
  },
  120_000,
);

/** One drawn map of its own through `planMapImages`, in a folder of the first project. */
async function planned(
  name: string,
  bytes: Buffer,
  extra: { blend?: object; reveal?: [number, number, number, number] },
) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "map.png"), bytes);
  const { width, height } = await sharp(bytes).metadata();
  const { blend, reveal } = extra;
  const layer = { id: "base", src: "map.png", x: 0, y: 0, width, height, ...(blend && { blend }) };
  const [x, y, w, h] = reveal ?? [0, 0, 0, 0];
  const reveals = [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]]; // prettier-ignore
  const map = { id: name, worldId: "w", width, height, layers: [layer], ...(reveal && { fog: { mapId: name, enabled: true, reveals } }) }; // prettier-ignore
  const files = new Map<string, Buffer>();
  const errors: string[] = [];
  const blender = new MapBlender({ ocean: null, worlds: [{ maps: [map] }] } as never, keptResults(path.join(dir, "kept"))); // prettier-ignore
  const [out] = await planMapImages([map] as never, () => dir, files, errors, undefined, blender);
  return { errors, bytes: files.get(out.layers[0].src!.slice("atlas/".length)) };
}

it.each([
  [1448, 1086, 30],
  [1448, 1086, 60],
  [2400, 1800, 30],
])(
  "a small reveal shows the same blended as without: %i x %i, %i px",
  async (width, height, size) => {
    const bytes = await drawnMap({ width, height });
    const reveal: [number, number, number, number] = [width / 2, height / 2, size, size];
    const plain = await planned("reveal-plain", bytes, { reveal });
    const blended = await planned("reveal-blended", bytes, { reveal, blend: { engine: 1 } });
    expect([...plain.errors, ...blended.errors]).toEqual([]);
    const [a, b] = [await rgba(plain.bytes!), await rgba(blended.bytes!)];
    let lit = 0;
    for (let i = 3; i < a.data.length; i += 4) if (a.data[i] > 0) lit++;
    expect(lit).toBe(size * size);
    expect(b.data.equals(a.data)).toBe(true);
  },
  60_000,
);

it("a picture too large to blend is an error that names the map, and stops nothing else", async () => {
  const wide = await drawnMap({ width: 16400, height: 300 });
  const { errors } = await planned("too-wide", wide, { blend: { engine: 1 } });
  expect(errors).toEqual([expect.stringMatching(/^map "too-wide" layer "base": .*16383/)]);
  expect((await planned("too-wide", wide, {})).errors).toEqual([]);
}, 60_000);

describe("the kept small copy", () => {
  const model = { ocean: null, worlds: [] } as never;

  it("is not kept when making it failed", async () => {
    const dir = path.join(root, "kept-failed");
    const blender = new MapBlender(model, keptResults(dir));
    expect(await blender.small(Buffer.from("no picture"), 1024)).toBeNull();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("is another entry when the copies are made in another way", async () => {
    let from: unknown[] = [];
    const kept = { get: async (key: unknown[]) => ((from = key), {}) };
    const keys: string[] = [];
    for (const side of Object.values(SMALL_MAP_SIDES)) {
      await new MapBlender(model, kept).small(Buffer.from("x"), side);
      expect(from).toEqual(expect.arrayContaining([side, SMALL_MAP_WEBP_OPTIONS]));
      keys.push(JSON.stringify(from));
    }
    expect(new Set(keys).size).toBe(2);
  });
});

it("the player build says when the ocean's colour comes from the maps", () => {
  expect(atlasOf(root, "main").ocean!.colorFromMaps).toBe(true);
});

describe("a picture that fades into the map round it (R-125)", () => {
  const LAND = "blend: { into: land }";
  /** The test world with its two ocean maps in the sea, and oskmark, inside one of them, as it says. */
  const town = (recipe: string | null, keptFrom?: string) => {
    const r = project(["quessaly-world", "skerrow-isles"], keptFrom);
    if (recipe) edit(r, "quessaly/_atlas/world.yaml", /(src: images\/oskmark\.png, [^}]*?) }/, `$1, ${recipe} }`); // prettier-ignore
    return r;
  };
  const scans = (r: string, c: string) =>
    quietly(async () => {
      const dir = store(r, c);
      const config = path.join(r, "atlas.config.json");
      const mustNotShip = path.join(path.dirname(dir), "must-not-ship.json");
      return [
        await checkFogSafety({ dir, config, layout: "store", campaign: c, publish: true }),
        await checkImagePrivacy({ dir, config, campaign: c }),
        checkIsolation({ dir, config, mustNotShip }),
      ];
    });
  let faded: string;
  beforeAll(async () => {
    faded = town(LAND, root);
    await build(faded);
  }, 60_000);

  it("fades on every side, open and fogged, and the scans are clean", async () => {
    const was = (await rgba(inner)).data;
    for (const c of CAMPAIGNS) {
      const [layer] = mapOf(faded, c, "oskmark").layers;
      expect(layer).toMatchObject({ blended: true, x: 0, y: 0, width: 600, height: 400 });
      expect(layer.src).toMatch(c === "sandbox" ? /\.fog\.png$/ : /[0-9a-f]\.webp$/);
      const { data, info } = await rgba(file(faded, c, layer.src));
      expect(info).toMatchObject({ width: 600, height: 400 });
      const px = (x: number, y: number) => [...data.subarray((y * 600 + x) * 4, (y * 600 + x) * 4 + 4)]; // prettier-ignore
      for (let x = 0; x < 600; x++) expect([...px(x, 0), ...px(x, 399)]).toEqual(Array(8).fill(0));
      for (let y = 0; y < 400; y++) expect([...px(0, y), ...px(599, y)]).toEqual(Array(8).fill(0));
      const spot = (200 * 600 + 200) * 4;
      expect(px(200, 200)).toEqual([...was.subarray(spot, spot + 4)]);
      // Under sandbox's fog (x >= 300).
      expect(px(450, 200)[3]).toBe(c === "sandbox" ? 0 : 255);
      expect(await scans(faded, c)).toEqual([0, 0, 0]);
      const text = fs.readFileSync(path.join(store(faded, c), "atlas.json"), "utf8");
      expect(text).not.toMatch(/"(blend|into|leaveOut|fade|softEdge)":/);
    }
  }, 60_000);

  it("the DM's own atlas shows the original, and says it has no edge; the ones in the sea don't", async () => {
    const r = town(LAND);
    const built = await quietly(() => runBuild({ player: false, strict: false }, r));
    expect(built, built.error).toMatchObject({ ok: true });
    const { maps } = JSON.parse(fs.readFileSync(path.join(r, ".local-atlas/atlas.json"), "utf8")) as AtlasProject; // prettier-ignore
    const flagged = maps.filter((m) => m.layers.some((l) => "blended" in l));
    expect(flagged.map((m) => m.id)).toEqual(["oskmark"]);
    expect(flagged[0].layers[0]).toMatchObject({ blended: true });
    const { x, y } = flagged[0].layers[0].softEdge!;
    expect([x[0], y[0]]).toEqual([0, 0]);
    // The strip is as wide on every side; the picture is 600 by 400.
    expect(x[1] * 600).toBeCloseTo(y[1] * 400);
    expect(flagged[0].layers[0].src).toMatch(/oskmark\.png$/);
  }, 60_000);

  it("changing pixels under fog changes nothing that ships", async () => {
    const other = town(LAND, root);
    const { data, info } = await rgba(inner);
    for (let y = 0; y < 400; y++)
      for (let x = 301; x < 600; x++) data.set([(x * 7) % 256, y % 256, 255, 255], (y * 600 + x) * 4); // prettier-ignore
    picture(other, "quessaly", "oskmark.png", await sharp(data, { raw: info }).png().toBuffer());
    await build(other);
    expect(shipped(other, "sandbox")).toEqual(shipped(faded, "sandbox"));
    const main = (r: string) => mapOf(r, "main", "oskmark").layers[0].src;
    expect(main(other)).not.toBe(main(faded));
  }, 60_000);

  it("gives no colour to any sea: all else is byte for byte as without it", async () => {
    const plain = town(null, root);
    await build(plain);
    for (const c of CAMPAIGNS) {
      expect(atlasOf(faded, c).ocean).toEqual(atlasOf(plain, c).ocean);
      const others = (r: string) => atlasOf(r, c).maps.filter((m) => m.id !== "oskmark");
      expect(others(faded)).toEqual(others(plain));
      const { layers: _a, ...a } = mapOf(faded, c, "oskmark");
      const { layers: _b, ...b } = mapOf(plain, c, "oskmark");
      expect(a).toEqual(b);
      const [now, before] = [shipped(faded, c), shipped(plain, c)];
      const own = mapOf(plain, c, "oskmark").layers.flatMap((l) => [l.src, l.small]);
      for (const rel of Object.keys(before)) {
        if (rel.endsWith(".json") || own.includes(`atlas/${rel}`)) continue;
        expect(now[rel] === before[rel], rel).toBe(true);
      }
    }
  }, 60_000);

  it("an open map can't ship a fogged map's picture by fading it", async () => {
    const r = project([], root);
    const again = await sharp(inner).png({ compressionLevel: 1 }).toBuffer();
    picture(r, "quessaly", "quessaly-world.png", again);
    edit(r, "quessaly/_atlas/world.yaml", /(src: images\/quessaly-world\.png, [^}]*?) }/, `$1, ${LAND} }`); // prettier-ignore
    let said = "";
    for (const k of ["log", "warn", "error"] as const)
      vi.spyOn(console, k).mockImplementation((...a) => void (said += `${a.join(" ")}\n`));
    expect(await runBuild({ player: true, strict: true }, r)).toMatchObject({ ok: false });
    expect(said).toMatch(/map "oskmark": its unfogged image would ship as .* \(same pixels;/);
  }, 60_000);

  it("a picture too large says so, and not of the sea", async () => {
    const wide = await drawnMap({ width: 16400, height: 300 });
    const { errors } = await planned("land-too-wide", wide, { blend: { into: "land" } });
    expect(errors).toEqual([expect.stringMatching(/can't fade into the map round it: .*16383/)]);
  }, 60_000);

  it("a picture of which nothing would be left says so and doesn't ship", async () => {
    const long = await drawnMap({ width: 1200, height: 60 });
    const { errors } = await planned("land-nothing", long, { blend: { into: "land", trim: 0.03 } });
    expect(errors).toEqual([expect.stringMatching(/into the map round it: nothing of it is left/)]);
  }, 60_000);
});
