// @vitest-environment node
/**
 * R-91: the small copy of a world map, for the ocean view. Built from a temp
 * copy of the test world, whose `quessaly-world` gets a big picture; it is
 * fogged in `sandbox` (a slanted edge and a hole) and open in `main`.
 *
 * The copy is one more picture players can fetch, so it must hold to all the
 * whole picture holds to: made after the fog is painted out, named by its
 * content, in the campaign's own store only, and read by the scans.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { smallMapCopy } from "../../../scripts/atlas/build/smallMap";
import { run as checkFogSafety } from "../../../scripts/check-fog-safety";
import { run as checkIsolation } from "../../../scripts/check-campaign-isolation";
import { SMALL_MAP_SIDES, smallMapSide } from "../../atlas/assets/imageEncoding";
import { isLit } from "../../atlas/fog/effectiveLit";
import type { AtlasProject, FogOverlay, MapLayer } from "../../atlas/content/schema";

const REPO = path.resolve(__dirname, "../../..");
const WORLD = "quessaly-world"; // 600 by 400 map units
const FOG: FogOverlay = {
  mapId: WORLD,
  enabled: true,
  reveals: [[[0, 0], [560, 0], [507, 400], [0, 400]]], // prettier-ignore
  conceals: [[[101, 31], [133, 33], [117, 62]]], // prettier-ignore
};
const BIG = { width: 3600, height: 2400 };
/** The size of a real land; it lies in the world as `INSIDE`. */
const MIDDLE = { width: 1500, height: 1000 };
const INSIDE = "oskmark";

let root: string;
const store = (c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const atlasOf = (dir: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, "atlas.json"), "utf8")) as AtlasProject;
const layerOf = (dir: string, map = WORLD) =>
  atlasOf(dir).maps.find((m) => m.id === map)!.layers[0];
const read = (dir: string, src: string) =>
  fs.readFileSync(path.join(dir, src.replace(/^atlas\//, "")));

/** Grain, so that it is heavy, as painted art is. */
function painted({ width, height } = BIG): Buffer {
  let seed = 5;
  const px = Buffer.alloc(width * height * 3);
  for (let i = 0; i < px.length; i++) {
    seed = (seed * 16807) % 2147483647;
    px[i] = 90 + (seed & 63);
  }
  return px;
}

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

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r91-"));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  await sharp(painted(), { raw: { ...BIG, channels: 3 } })
    .withExif({ IFD0: { ImageDescription: "the DM's own words" } })
    .png({ compressionLevel: 1 })
    .toFile(path.join(root, "content-next/quessaly/_atlas/images/quessaly-world.png"));
  // A map inside it, open in main and under fog in sandbox.
  await sharp(painted(MIDDLE), { raw: { ...MIDDLE, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toFile(path.join(root, "content-next/quessaly/_atlas/images/oskmark.png"));
  const yaml = path.join(root, "content-next/_atlas/campaigns/sandbox.yaml");
  const text = fs.readFileSync(yaml, "utf8");
  const open = `  ${WORLD}:\n    state: open\n`;
  expect(text).toContain(open);
  fs.writeFileSync(
    yaml,
    text.replace(
      open,
      `  ${WORLD}:\n    state: fogged\n    reveals: ${JSON.stringify(FOG.reveals)}\n    conceals: ${JSON.stringify(FOG.conceals)}\n`,
    ),
  );
  const r = await quietly(() => runBuild({ player: true, strict: true }, root));
  expect(r, r.error).toMatchObject({ ok: true });
}, 120_000);
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("which pictures get a copy", () => {
  it("an open world map: a light WebP of at most the small size, named by its content", async () => {
    const { src, small } = layerOf(store("main"));
    expect(small).toMatch(/^atlas\/assets\/maps\/[0-9a-f]{16}\.webp$/);
    const copy = read(store("main"), small!);
    const { width, height, format, exif } = await sharp(copy).metadata();
    expect({ width, height, format }).toEqual({ width: SMALL_MAP_SIDES.large, height: 1365, format: "webp" }); // prettier-ignore
    expect(exif).toBeUndefined();
    expect(copy.length * 2).toBeLessThan(read(store("main"), src).length);
    // Listed with the other pictures.
    expect(atlasOf(store("main")).assets.map((a) => a.src)).toEqual(
      expect.arrayContaining([src, small]),
    );
  });

  it("a map inside another too, and a smaller picture a smaller one (R-123)", async () => {
    const open = layerOf(store("main"), INSIDE);
    expect(open.small).toMatch(/\.webp$/);
    const copy = await sharp(read(store("main"), open.small!)).metadata();
    expect([copy.width, smallMapSide(open)]).toEqual([1024, 1024]);
    const fogged = layerOf(store("sandbox"), INSIDE);
    // Fog keeps a copy a PNG; the scans below read this one as well.
    expect(fogged.small).toMatch(/\.png$/);
    const { width } = await sharp(read(store("sandbox"), fogged.small!)).metadata();
    expect(width).toBe(1024);
  });

  it("the whole picture ships as before, every pixel", async () => {
    const whole = await sharp(read(store("main"), layerOf(store("main")).src))
      .raw()
      .toBuffer();
    expect(whole.equals(painted())).toBe(true);
  });

  it("the atlas says how wide a picture is where its map is measured otherwise (R-125)", () => {
    expect(layerOf(store("main")).pxWidth).toBe(BIG.width);
    expect(layerOf(store("sandbox")).pxWidth).toBe(BIG.width);
    expect(layerOf(store("main"), "hookhaven").pxWidth).toBeUndefined();
  });

  it("a small picture gets none", () => {
    for (const c of ["main", "sandbox"]) {
      for (const m of atlasOf(store(c)).maps) {
        if (![WORLD, "oskmark"].includes(m.id))
          for (const l of m.layers) expect(l.small, m.id).toBeUndefined();
      }
    }
  });

  it("a big picture that is light already gets none, and one that can't be read none", async () => {
    const plain = sharp({
      create: { width: SMALL_MAP_SIDES.large + 50, height: 900, channels: 3, background: "#456" },
    });
    expect(
      await smallMapCopy(await plain.webp({ quality: 1 }).toBuffer(), SMALL_MAP_SIDES.large),
    ).toBeNull();
    expect(await smallMapCopy(Buffer.from("no picture"), SMALL_MAP_SIDES.large)).toBeNull();
  });
});

describe("the copy of a fogged map", () => {
  it("shows nothing at any pixel whose centre is under fog, and keeps no colour there", async () => {
    const layer = layerOf(store("sandbox"));
    expect(layer.small).toMatch(/^atlas\/assets\/maps\/[0-9a-f]{16}\.fog\.png$/);
    const { data, info } = await sharp(read(store("sandbox"), layer.small!))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.channels]).toEqual([SMALL_MAP_SIDES.large, 4]);
    let fogged = 0;
    let shown = 0;
    let leaks = 0;
    for (let row = 0; row < info.height; row++) {
      for (let col = 0; col < info.width; col++) {
        const at = (row * info.width + col) * 4;
        const x = ((col + 0.5) * 600) / info.width;
        const y = ((row + 0.5) * 400) / info.height;
        if (isLit(x, y, FOG)) {
          if (data[at + 3] === 255) shown++;
        } else {
          fogged++;
          if (data.readUInt32BE(at) !== 0) leaks++;
        }
      }
    }
    expect(leaks).toBe(0);
    expect(fogged).toBeGreaterThan(100_000);
    expect(shown).toBeGreaterThan(100_000);
  });

  it("is far lighter than one that keeps every colour (R-108)", async () => {
    const copy = read(store("sandbox"), layerOf(store("sandbox")).small!);
    const everyColour = await sharp(read(store("sandbox"), layerOf(store("sandbox")).src))
      .resize(SMALL_MAP_SIDES.large)
      .png()
      .toBuffer();
    expect(copy.length * 2).toBeLessThan(everyColour.length);
  });

  it("each campaign has its own copy, and not the other's", () => {
    const maps = (c: string) => fs.readdirSync(path.join(store(c), "assets", "maps"));
    const name = (c: string) => path.basename(layerOf(store(c)).small!);
    expect(maps("main")).toContain(name("main"));
    expect(maps("main")).not.toContain(name("sandbox"));
    expect(maps("sandbox")).toContain(name("sandbox"));
    expect(maps("sandbox")).not.toContain(name("main"));
  });
});

describe("the scans read the copy", () => {
  let n = 0;
  /** sandbox's store with this put in place of the copy; undefined keeps it, null takes the file away. */
  async function planted(
    change?: { bytes: Buffer | null; name?: string },
    map = WORLD,
  ): Promise<string> {
    const dir = path.join(root, "scan", String(n++), "atlas");
    fs.cpSync(path.dirname(store("sandbox")), path.dirname(dir), { recursive: true });
    if (!change) return dir;
    const atlas = atlasOf(dir);
    const layer = atlas.maps.find((m) => m.id === map)!.layers[0] as MapLayer;
    const file = (src: string) => path.join(dir, src.replace(/^atlas\//, ""));
    fs.rmSync(file(layer.small!));
    if (change.name) layer.small = `atlas/assets/maps/${change.name}`;
    if (change.bytes) fs.writeFileSync(file(layer.small!), change.bytes);
    fs.writeFileSync(path.join(dir, "atlas.json"), JSON.stringify(atlas));
    return dir;
  }
  const config = () => path.join(root, "atlas.config.json");
  const fogScan = (dir: string) =>
    quietly(() =>
      checkFogSafety({
        dir,
        config: config(),
        layout: "store",
        campaign: "sandbox",
        publish: true,
      }),
    );
  const isolation = (dir: string) =>
    quietly(() =>
      checkIsolation({
        dir,
        config: config(),
        layout: "store",
        mustNotShip: path.join(path.dirname(dir), "must-not-ship.json"),
      }),
    );
  /** What a copy made before the fog is painted out would be. */
  const unfogged = (map = WORLD) =>
    sharp(read(store("main"), layerOf(store("main"), map).src))
      .resize(smallMapSide(layerOf(store("main"), map)))
      .ensureAlpha();

  it("the store as built is clean", async () => {
    const dir = await planted();
    expect(await fogScan(dir)).toBe(0);
    expect(await isolation(dir)).toBe(0);
  });

  it("a copy without its fog is 13 by its name and 16 by its pixels", async () => {
    const bytes = await unfogged().webp().toBuffer();
    expect(await fogScan(await planted({ bytes, name: "0123456789abcdef.webp" }))).toBe(13);
    expect(await fogScan(await planted({ bytes: await unfogged().png().toBuffer() }))).toBe(16);
  });

  it("the same for the copy of a smaller picture", async () => {
    const png = await unfogged(INSIDE).png().toBuffer();
    expect(await fogScan(await planted({ bytes: png }, INSIDE))).toBe(16);
    expect(await fogScan(await planted({ bytes: null }, INSIDE))).toBe(17);
  });

  it("a copy that keeps the colour under its fog is 27", async () => {
    const { data, info } = await unfogged().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) data[i] = 0;
    const { width, height } = info;
    const bytes = await sharp(data, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    expect(await fogScan(await planted({ bytes }))).toBe(27);
  });

  it("a copy that isn't there is 17, and 25 in the campaign scan", async () => {
    const dir = await planted({ bytes: null });
    expect(await fogScan(dir)).toBe(17);
    expect(await isolation(dir)).toBe(25);
  });
});
