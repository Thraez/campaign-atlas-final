// @vitest-environment node
/**
 * R-122, engine 2 in the player build: the land of each picture stays and the
 * water is painted anew. A temp copy of the test world with painted pictures:
 * `quessaly-world` lies on the ocean in both campaigns, `oskmark` is inside it
 * and fogged in `sandbox`, and `skerrow-isles` ships to `main` only.
 *
 * The safety tests compare whole outputs, byte for byte, with and without what
 * is hidden: a map, land under fog, a map nobody has seen any of, and what an
 * earlier build kept.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { MapBlender } from "../../../scripts/atlas/build/blendMaps";
import { planMapImages, storeMapPicture } from "../../../scripts/atlas/build/campaignStore";
import { KEPT_DIR, keptResults, type KeptResults } from "../../../scripts/atlas/build/keptResults";
import { run as checkFogSafety } from "../../../scripts/check-fog-safety";
import { run as checkIsolation } from "../../../scripts/check-campaign-isolation";
import { run as checkImagePrivacy } from "../../../scripts/check-image-privacy";
import type { AtlasProject, MapDocument, SeaTint } from "../../atlas/content/schema";
import { paintedMap, type PaintedOptions } from "../helpers/paintedMap";

const REPO = path.resolve(__dirname, "../../..");
const CAMPAIGNS = ["main", "sandbox"] as const;
const roots: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-soft-"));
  roots.push(dir);
  return dir;
};
const quietly = async <T>(run: () => T | Promise<T>): Promise<T> => {
  for (const k of ["log", "warn", "error"] as const)
    vi.spyOn(console, k).mockImplementation(() => {});
  try {
    return await run();
  } finally {
    vi.restoreAllMocks();
  }
};
afterEach(() => vi.restoreAllMocks());
afterAll(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

const png = (width: number, height: number, opts: PaintedOptions = {}) =>
  sharp(paintedMap(width, height, opts).data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
const rgba = (bytes: Buffer | string) => sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); // prettier-ignore

const edit = (root: string, rel: string, from: string | RegExp, to: string) => {
  const f = path.join(root, "content-next", rel);
  const text = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
  const next = text.replace(from, to);
  expect(next, `${rel}: ${from}`).not.toBe(text);
  fs.writeFileSync(f, next);
};

/** One picture's island lies left, where `sandbox` sees `oskmark`; the other's right too, under its fog. */
const SEEN: PaintedOptions = { islands: [[0.25, 0.5, 0.1]], cape: false, letters: false };
const MORE: PaintedOptions = { islands: [[0.25, 0.5, 0.1], [0.76, 0.5, 0.14]], cape: true }; // prettier-ignore

async function project(
  opts: { inner?: PaintedOptions; engine?: Record<string, number>; keptFrom?: string } = {},
) {
  const root = temp();
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  const { keptFrom } = opts;
  if (keptFrom) fs.cpSync(path.join(keptFrom, KEPT_DIR), path.join(root, KEPT_DIR), { recursive: true }); // prettier-ignore
  const put = (world: string, name: string, bytes: Buffer) =>
    fs.writeFileSync(path.join(root, "content-next", world, "_atlas/images", name), bytes);
  put("quessaly", "quessaly-world.png", await png(600, 400));
  put(
    "quessaly",
    "oskmark.png",
    await png(600, 400, { sea: [28, 92, 80], ...(opts.inner ?? MORE) }),
  );
  put("skerrow", "skerrow-isles.png", await png(500, 500, { sea: [64, 48, 108] }));
  for (const [world, id] of [
    ["quessaly", "quessaly-world"],
    ["quessaly", "oskmark"],
    ["skerrow", "skerrow-isles"],
  ]) {
    const recipe = `blend: { engine: ${opts.engine?.[id] ?? 2} }`;
    edit(root, `${world}/_atlas/world.yaml`, new RegExp(`(src: images/${id}\\.png, [^}]*?) }`), `$1, ${recipe} }`); // prettier-ignore
  }
  return root;
}
const build = async (root: string) => {
  const r = await quietly(() => runBuild({ player: true, strict: true }, root));
  expect(r, r.error).toMatchObject({ ok: true });
  return root;
};
const store = (root: string, c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const atlasOf = (root: string, c: string) =>
  JSON.parse(fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8")) as AtlasProject;
const mapOf = (root: string, c: string, id: string) =>
  atlasOf(root, c).maps.find((m) => m.id === id)!;
const file = (root: string, c: string, src: string) =>
  path.join(store(root, c), src.replace(/^atlas\//, ""));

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
const sameOutput = (a: Record<string, string>, b: Record<string, string>) => {
  expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
  for (const rel of Object.keys(a)) expect(a[rel] === b[rel], rel).toBe(true);
};

let root: string;
beforeAll(async () => {
  root = await build(await project());
}, 180_000);

describe("what ships", () => {
  it("the land and the sea's pictures under names that say nothing, and no recipe", async () => {
    const atlas = atlasOf(root, "main");
    const seas = [atlas.ocean!, ...atlas.maps].flatMap((o) => (o.tint ? [o.tint] : []));
    expect(seas).toHaveLength(4);
    for (const { src, grain } of seas) {
      for (const s of [src, grain!.src]) {
        expect(s).toMatch(/^atlas\/assets\/maps\/[0-9a-f]{16}\.webp$/);
        expect(fs.existsSync(file(root, "main", s))).toBe(true);
      }
      expect(grain!.size).toBeGreaterThan(0);
    }
    const [layer] = mapOf(root, "main", "quessaly-world").layers;
    expect(layer).toMatchObject({ blended: true, x: 0, y: 0, width: 600, height: 400 });
    const { data } = await rgba(file(root, "main", layer.src));
    const was = paintedMap(600, 400).data;
    const land = (208 * 600 + 276) * 4;
    expect(data.subarray(land, land + 4)).toEqual(Buffer.from(was.subarray(land, land + 4)));
    expect([...data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    expect(fs.readFileSync(path.join(store(root, "main"), "atlas.json"), "utf8")).not.toMatch(
      /"(blend|engine|leaveOut|reach|texture|trim|fade|coast|glow|settled)"/,
    );
  });

  it("passes the scans, the fogged picture as a PNG they read", async () => {
    const [layer] = mapOf(root, "sandbox", "oskmark").layers;
    expect(layer.src).toMatch(/\.fog\.png$/);
    const config = path.join(root, "atlas.config.json");
    for (const c of CAMPAIGNS) {
      const dir = store(root, c);
      const mustNotShip = path.join(path.dirname(dir), "must-not-ship.json");
      await quietly(async () => {
        expect(await checkFogSafety({ dir, config, layout: "store", campaign: c, publish: true })).toBe(0); // prettier-ignore
        expect(await checkImagePrivacy({ dir, config, campaign: c })).toBe(0);
        expect(checkIsolation({ dir, config, mustNotShip })).toBe(0);
      });
    }
  }, 60_000);
});

describe("player safety: the same bytes with and without what is hidden", () => {
  it("a hidden map", async () => {
    const without = await project();
    fs.rmSync(path.join(without, "content-next/skerrow"), { recursive: true });
    edit(without, "_atlas/atlas.yaml", "  - skerrow\n", "");
    edit(without, "_atlas/atlas.yaml", /.*map: skerrow-isles.*\n/, "");
    edit(without, "_atlas/campaigns/sandbox.yaml", "  hookhaven:\n    state: open\n", "");
    edit(without, "_atlas/campaigns/main.yaml", / {2}(skerrow-isles|hookhaven):\n {4}state: open\n/g, ""); // prettier-ignore
    await build(without);
    sameOutput(shipped(root, "sandbox"), shipped(without, "sandbox"));
    // The test can fail: main gets the map, and its sea is another.
    expect(atlasOf(root, "main").ocean!.tint).not.toEqual(atlasOf(root, "sandbox").ocean!.tint);
  }, 120_000);

  it("land under fog, also when an earlier build kept its results with that land", async () => {
    // In sandbox `oskmark` is lit where x < 300: the second island and the cape are not.
    const without = await build(await project({ inner: SEEN }));
    const lit = (o: PaintedOptions) => paintedMap(600, 400, { sea: [28, 92, 80], ...o }).data;
    const [a, b] = [lit(MORE), lit(SEEN)];
    // What is lit is the same, but for the letters: take them from both.
    expect(a.length).toBe(b.length);
    const plain = await build(await project({ inner: { ...MORE, letters: false } }));
    sameOutput(shipped(plain, "sandbox"), shipped(without, "sandbox"));
    const main = (r: string) => mapOf(r, "main", "oskmark").layers[0].src;
    expect(main(plain)).not.toBe(main(without));
    // And with what the other build kept beside it, open maps and all.
    const warm = await build(await project({ inner: SEEN, keptFrom: plain }));
    for (const c of CAMPAIGNS) sameOutput(shipped(warm, c), shipped(without, c));
  }, 180_000);

  it("a second build uses what is kept and ships the same", async () => {
    const before = shipped(root, "main");
    const entries = fs.readdirSync(path.join(root, KEPT_DIR)).sort();
    await build(root);
    expect(fs.readdirSync(path.join(root, KEPT_DIR)).sort()).toEqual(entries);
    sameOutput(shipped(root, "main"), before);
  }, 60_000);
});

/** Maps of pictures through the build's own two steps, without the rest of an atlas. */
type Picture = { bytes: Buffer; at: [number, number, number, number]; blend?: object | null; opacity?: number }; // prettier-ignore
type Drawn = { id: string; pictures: Picture[]; fog?: object; size?: [number, number]; wrapX?: boolean }; // prettier-ignore
async function sea(drawn: Drawn[], ocean: object = {}, kept?: KeptResults) {
  const dir = temp();
  const maps = drawn.map(({ id, pictures, fog, size: [width, height] = [2000, 1000], wrapX }) => ({
    id,
    worldId: "w",
    width,
    height,
    wrapX,
    fog,
    layers: pictures.map(({ bytes, at: [x, y, w, h], blend = {}, opacity }, i) => {
      fs.writeFileSync(path.join(dir, `${id}${i}.png`), bytes);
      return { id: `${id}${i}`, src: `${id}${i}.png`, x, y, width: w, height: h, zIndex: i, opacity: opacity ?? 1, blend: blend ?? undefined }; // prettier-ignore
    }),
  }));
  const files = new Map<string, Buffer>();
  const errors: string[] = [];
  const blender = new MapBlender(
    { ocean, worlds: [{ maps }] } as never,
    kept ?? { get: (_, make) => make() },
  );
  const out: MapDocument[] = await planMapImages(maps as never, () => dir, files, errors, undefined, blender); // prettier-ignore
  const put = (b: Buffer, name: string) => storeMapPicture(files, b, name);
  const onOcean = maps.map((m, i) => ({ map: m.id, x: i * 3000, y: 0, scale: 1, rotation: 0 }));
  const of = (src: string) => files.get(src.slice("atlas/".length))!;
  return {
    errors,
    out,
    of,
    ocean: await blender.oceanSea(out, onOcean, put),
    seas: await Promise.all(out.map((m) => blender.mapSea(m, put))),
  };
}
/** The colour of a canvas's sea at a spot, without its grain. Outside its picture: the picture's edge, the plain colour. */
async function colourAt(of: (src: string) => Buffer, t: SeaTint, x: number, y: number) {
  const { data, info } = await rgba(of(t.src));
  const cell = (part: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(part * n)));
  const c = cell((x - t.x) / t.width, info.width);
  const r = cell((y - t.y) / t.height, info.height);
  return [...data.subarray((r * info.width + c) * 4, (r * info.width + c) * 4 + 3)];
}

describe("a map nobody has seen any of, and other pictures that show nothing", () => {
  it("leave no trace in the ocean: no colour, no place, no size", async () => {
    const bytes = await png(500, 380);
    const other = await png(480, 380, { sea: [64, 48, 108] });
    const one: Drawn = { id: "seen", pictures: [{ bytes, at: [0, 0, 1000, 760] }] };
    const dark = { mapId: "dark", enabled: true, reveals: [] };
    const alone = await sea([one]);
    const both = await sea([one, { id: "dark", pictures: [{ bytes: other, at: [0, 0, 1000, 760] }], fog: dark }]); // prettier-ignore
    expect(both.errors).toEqual([]);
    expect(both.ocean).toEqual(alone.ocean);
    expect(both.seas[1]).toBeNull();
    // Open, it does show.
    const open = await sea([one, { id: "dark", pictures: [{ bytes: other, at: [0, 0, 1000, 760] }] }]); // prettier-ignore
    expect(open.ocean!.tint).not.toEqual(alone.ocean!.tint);
  }, 60_000);

  it("a picture drawn clear changes neither the one beside it nor the sea", async () => {
    const a: Picture = { bytes: await png(500, 380), at: [0, 0, 1000, 760] };
    const b: Picture = { bytes: await png(400, 380, { sea: [64, 48, 108] }), at: [900, 0, 800, 760] }; // prettier-ignore
    const alone = await sea([{ id: "m", pictures: [a] }]);
    const clear = await sea([{ id: "m", pictures: [a, { ...b, opacity: 0 }] }]);
    expect(clear.seas).toEqual(alone.seas);
    expect(clear.out[0].layers[0].src).toBe(alone.out[0].layers[0].src);
    const shown = await sea([{ id: "m", pictures: [a, b] }]);
    expect(shown.out[0].layers[0].src).not.toBe(alone.out[0].layers[0].src);
  }, 60_000);

  it("a small look at land shows as it does without a recipe", async () => {
    const reveals = [[[500, 380], [530, 380], [530, 410], [500, 410]]]; // prettier-ignore
    const fog = { mapId: "m", enabled: true, reveals };
    const picture: Picture = { bytes: await png(1000, 760), at: [0, 0, 1000, 760] };
    const drawn = (blend: object | null): Drawn => ({ id: "m", size: [1000, 760], fog, pictures: [{ ...picture, blend }] }); // prettier-ignore
    const soft = await sea([drawn({ engine: 2 })]);
    const plain = await sea([drawn(null)]);
    const [one, two] = await Promise.all([soft, plain].map((s) => rgba(s.of(s.out[0].layers[0].src)))); // prettier-ignore
    expect(one.data.equals(two.data)).toBe(true);
    expect(one.data.filter((v, i) => i % 4 === 3 && v > 0)).toHaveLength(900);
    expect(soft.ocean).toBeNull();
  }, 60_000);
});

describe("canvases", () => {
  it("a chosen deep is the canvas's colour to the end; the map's own wins, the old default doesn't", async () => {
    const pictures = [{ bytes: await png(500, 380), at: [0, 0, 1000, 760] as Picture["at"] }];
    const own = async (oceanColor?: string) => {
      const dir = temp();
      fs.writeFileSync(path.join(dir, "a.png"), pictures[0].bytes);
      const layer = { id: "a", src: "a.png", x: 0, y: 0, width: 1000, height: 760, opacity: 1, blend: { engine: 2 } }; // prettier-ignore
      const map = { id: "m", worldId: "w", width: 1000, height: 760, oceanColor, layers: [layer] };
      const blender = new MapBlender({ ocean: { color: "#102030" }, worlds: [{ maps: [map] }] } as never, { get: (_, make) => make() }); // prettier-ignore
      const files = new Map<string, Buffer>();
      const [out] = await planMapImages([map] as never, () => dir, files, [], undefined, blender);
      const put = (b: Buffer, name: string) => storeMapPicture(files, b, name);
      const made = (await blender.mapSea(out, put))!;
      const { data } = await rgba(files.get(made.tint!.src.slice(6))!);
      return [made.color, `#${data.subarray(0, 3).toString("hex")}`];
    };
    expect(await own()).toEqual(["#102030", "#102030"]);
    expect(await own("#403020")).toEqual(["#403020", "#403020"]);
    expect(await own("#18313F")).toEqual(["#102030", "#102030"]);
  }, 60_000);

  it("a map that goes round has the coast of its other side too", async () => {
    // The island lies at the map's left side, so its pale water comes in on the right.
    const bytes = await png(500, 380, { islands: [[0.12, 0.5, 0.06]], cape: false });
    const drawn: Drawn = { id: "m", size: [1000, 760], pictures: [{ bytes, at: [0, 0, 1000, 760] }] }; // prettier-ignore
    const flat = await sea([drawn]);
    const round = await sea([{ ...drawn, wrapX: true }]);
    const at = (s: typeof flat) => colourAt(s.of, s.seas[0]!.tint!, 990, 380);
    expect((await at(round))[1]).toBeGreaterThan((await at(flat))[1] + 3);
  }, 60_000);

  it("both kinds on one ocean: the first keeps its picture, and its colours flow under the second", async () => {
    const a: Drawn = { id: "old", pictures: [{ bytes: await png(500, 380, { sea: [64, 48, 108] }), at: [0, 0, 1000, 760], blend: { engine: 1 } }] }; // prettier-ignore
    const b: Drawn = { id: "new", pictures: [{ bytes: await png(500, 380), at: [0, 0, 1000, 760] }] }; // prettier-ignore
    const [first, both] = [await sea([a]), await sea([a, b])];
    expect(both.errors).toEqual([]);
    expect(both.out[0].layers[0].src).toBe(first.out[0].layers[0].src);
    expect(both.seas[0]).toEqual(first.seas[0]);
    expect(both.ocean!.tint!.grain).toBeDefined();
    const [r, g] = await colourAt(both.of, both.ocean!.tint!, 300, 500);
    expect(r).toBeGreaterThan(g);
  }, 60_000);

  it("a picture that shows open sea and no coast leaves the first kind's sea in place", async () => {
    const old = { bytes: await png(500, 380, { sea: [64, 48, 108] }), blend: { engine: 1 } };
    const open = { bytes: await png(500, 380, { islands: [], cape: false, letters: false }) };
    const a: Drawn = { id: "old", pictures: [{ ...old, at: [0, 0, 1000, 760] }] };
    const b: Drawn = { id: "new", pictures: [{ ...open, at: [0, 0, 1000, 760] }] };
    // Alone it gives a colour and nothing more: it has sea, and no coast.
    const alone = await sea([b]);
    expect(alone.ocean).toEqual({ color: expect.any(String), colorFromMaps: true });

    const [first, both] = [await sea([a]), await sea([a, b])];
    expect(both.errors).toEqual([]);
    const [was, is] = [first.ocean!.tint!, both.ocean!.tint!];
    expect(is).toEqual(was);
    // In the open sea of the first map it has that map's colour, and it is clear at its edge.
    const tint = await rgba(both.of(is.src));
    const [r, g] = await colourAt(both.of, is, 150, 380);
    expect(r).toBeGreaterThan(g);
    expect(tint.data[3]).toBe(0);

    // One picture of each kind on the same map: over the map's own colour.
    const pictures: Picture[] = [
      { ...old, at: [0, 0, 1000, 760] },
      { ...open, at: [1000, 0, 1000, 760] },
    ];
    const one = await sea([{ id: "m", pictures }]);
    expect(one.seas[0]!.color).toBe(alone.ocean!.color);
    const [r1, g1] = await colourAt(one.of, one.seas[0]!.tint!, 150, 380);
    expect(r1).toBeGreaterThan(g1);
  }, 60_000);

  it("is made anew for what changed only", async () => {
    const dir = path.join(temp(), "kept");
    const store = keptResults(dir);
    const made: string[] = [];
    const kept: KeptResults = {
      get: (from, make) =>
        store.get(from, () => {
          made.push(String(from[0]).replace(/ \d+$/, ""));
          return make();
        }),
    };
    const bytes = [await png(500, 380), await png(400, 380)];
    const drawn = (dx: number, second: number): Drawn => ({
      id: "m",
      size: [40000, 1000],
      pictures: [
        { bytes: bytes[0], at: [dx, 0, 1000, 760] },
        { bytes: bytes[1], at: [dx + second, 0, 800, 760] },
      ],
    });
    const first = await sea([drawn(0, 1100)], {}, kept);
    expect(made).toContain("soft sea");
    made.length = 0;
    // Nothing changed: nothing is made, the sea too, and it is the same.
    const again = await sea([drawn(0, 1100)], {}, kept);
    expect(made).toEqual([]);
    expect([again.ocean, again.seas]).toEqual([first.ocean, first.seas]);
    // Both moved together: the same two pictures, in a sea at another place.
    const moved = await sea([drawn(5000, 1100)], {}, kept);
    expect(new Set(made)).toEqual(new Set(["soft sea"]));
    expect(moved.seas).not.toEqual(first.seas);
    // As it is made without what was kept.
    const fresh = await sea([drawn(5000, 1100)]);
    expect([moved.ocean, moved.seas]).toEqual([fresh.ocean, fresh.seas]);
    made.length = 0;
    // Nearer to each other: their coasts add up in another way.
    await sea([drawn(0, 900)], {}, kept);
    expect(made).toContain("soft");
  }, 60_000);
});
