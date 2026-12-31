// @vitest-environment node
/**
 * R-122: the live preview of maps that blend into the sea. What the editor's
 * server makes for a recipe is what the build ships for it, and the server
 * reads nothing outside the content folder. Drawn, invented maps only.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { QUICK_SIDE } from "../../../scripts/atlas/editor-routes/blend";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import type { AtlasProject } from "../../atlas/content/schema";
import { drawnMap, PLATE } from "../helpers/drawnMap";

const REPO = path.resolve(__dirname, "../../..");
const WORLD = "quessaly/_atlas/images/quessaly-world.png";
const ISLES = "skerrow/_atlas/images/skerrow-isles.png";
const TOWN = "quessaly/_atlas/images/oskmark.png";
const LAND = { into: "land", trim: 0.02, leaveOut: [PLATE] };
const RECIPE = { engine: 1, trim: 0.08, leaveOut: [PLATE] };

let root: string;
let server: http.Server;
let origin: string;
const at = (rel: string) => path.join(root, "content-next", rel);
const shippedFile = (src: string) =>
  path.join(root, ".atlas-campaigns/main/atlas", src.replace(/^atlas\//, ""));

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-blend-")));
  fs.cpSync(path.join(REPO, "content-next"), at(""), { recursive: true });
  // The build reads the one, the editor the other.
  for (const name of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, name));
  }
  fs.writeFileSync(at(WORLD), await drawnMap({ width: 1000, height: 700 }));
  fs.writeFileSync(at(ISLES), await drawnMap({ width: 500, height: 500, sea: "#40306c" }));
  for (const [file, id, recipe] of [
    ["quessaly", "quessaly-world", RECIPE],
    ["quessaly", "oskmark", LAND],
    ["skerrow", "skerrow-isles", RECIPE],
  ] as const) {
    // prettier-ignore
    const yaml = at(`${file}/_atlas/world.yaml`);
    const text = fs.readFileSync(yaml, "utf8");
    const next = text.replace(
      new RegExp(`(src: images/${id}\\.png, [^}]*?) }`),
      `$1, blend: ${JSON.stringify(recipe)} }`,
    );
    expect(next).not.toBe(text);
    fs.writeFileSync(yaml, next);
  }
  for (const k of ["log", "warn", "error"] as const) {
    vi.spyOn(console, k).mockImplementation(() => {});
  }
  const built = await runBuild({ player: true, strict: true }, root);
  expect(built, built.error).toMatchObject({ ok: true });
  const router = createDevRouter(EDITOR_V2_ROUTES, root);
  server = http.createServer((req, res) =>
    router(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(root, { recursive: true, force: true });
});

const post = (route: string, body: unknown, headers: Record<string, string> = { Origin: origin }) =>
  fetch(origin + route, { method: "POST", headers, body: JSON.stringify(body) });
// The bytes, not the path: sharp keeps a file open, and Windows then can't delete it.
const pixels = async (b: Buffer | string) =>
  sharp(typeof b === "string" ? fs.readFileSync(b) : b)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
const atlas = () =>
  JSON.parse(fs.readFileSync(shippedFile("atlas/atlas.json"), "utf8")) as AtlasProject;

describe("the preview is what is built", () => {
  it("a picture, pixel for pixel; the quick one is small", async () => {
    const [layer] = atlas().maps.find((m) => m.id === "quessaly-world")!.layers;
    expect(layer.blended).toBe(true);
    const res = await post(P.blendPicture, { path: WORLD, blend: RECIPE });
    expect(res.status).toBe(200);
    const made = await pixels(Buffer.from(await res.arrayBuffer()));
    const built = await pixels(shippedFile(layer.src));
    expect(made.info).toMatchObject({ width: 1000, height: 700 });
    expect(made.data.equals(built.data)).toBe(true);

    const quick = await post(P.blendPicture, { path: WORLD, blend: RECIPE, quick: true });
    const small = await pixels(Buffer.from(await quick.arrayBuffer()));
    expect(small.info.width).toBe(QUICK_SIDE);
    // Another recipe is another picture, though the file is the same.
    const other = await post(P.blendPicture, { path: WORLD, blend: { ...RECIPE, trim: 0.2 } });
    const wide = await pixels(Buffer.from(await other.arrayBuffer()));
    expect(wide.data.equals(built.data)).toBe(false);
  }, 60_000);

  it("a picture that fades into the map round it, and it gives the sea nothing (R-125)", async () => {
    const { id, width, height, layers } = atlas().maps.find((m) => m.id === "oskmark")!;
    const own = { id: "base", x: 0, y: 0, width: layers[0].width, height: layers[0].height };
    const on = { layer: "base", map: { id, width, height, layers: [own] } };
    const ask = (blend: unknown, more = {}) => post(P.blendPicture, { path: TOWN, blend, on, ...more }); // prettier-ignore
    const res = await ask(LAND);
    expect(res.status).toBe(200);
    const made = await pixels(Buffer.from(await res.arrayBuffer()));
    const built = await pixels(shippedFile(layers[0].src));
    expect(made.data.equals(built.data)).toBe(true);
    expect(made.data[3]).toBe(0);
    // The quick one has the same edge, only smaller.
    const quick = await pixels(Buffer.from(await (await ask(LAND, { quick: true })).arrayBuffer()));
    expect(quick.data[3]).toBe(0);

    // The DM's own /atlas asks by its place, and gets the same (R-129).
    const place = (map: string, layer = "base", world = "quessaly", path = TOWN) =>
      fetch(`${origin}${P.blendedImage}?${new URLSearchParams({ world, map, layer, path })}`);
    const shown = await place("oskmark");
    expect(shown.headers.get("content-type")).toBe("image/png");
    const dm = await pixels(Buffer.from(await shown.arrayBuffer()));
    expect(dm.data.equals(built.data)).toBe(true);
    // One that can't fade shows its original, as the editor does.
    const file = at("quessaly/_atlas/world.yaml");
    const text = fs.readFileSync(file, "utf8");
    const gone = { into: "land", leaveOut: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }; // prettier-ignore
    fs.writeFileSync(file, text.replace(JSON.stringify(LAND), JSON.stringify(gone)));
    expect(fs.readFileSync(file, "utf8")).not.toBe(text);
    const whole = Buffer.from(await (await place("oskmark")).arrayBuffer());
    expect(whole.equals(fs.readFileSync(at(TOWN)))).toBe(true);
    // So does one whose place can't be found: a broken world file, or an id that was changed since.
    const isWhole = async (res: Response) =>
      Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(at(TOWN)));
    fs.writeFileSync(file, `${text}\n"broken`);
    expect(await isWhole(await place("oskmark"))).toBe(true);
    fs.writeFileSync(file, text);
    expect(await isWhole(await place("gone"))).toBe(true);
    expect(await isWhole(await place("oskmark", "gone"))).toBe(true);
    // Only a map's picture is ever read.
    expect((await place("oskmark", "base", "../quessaly")).status).toBe(403);
    for (const path of ["", "quessaly/_atlas/world.yaml", "../secret.png"])
      expect((await place("gone", "base", "quessaly", path)).status).toBe(403);
    expect((await place("gone", "base", "quessaly", TOWN.replace("osk", "x"))).status).toBe(404);

    const none = await ask(gone);
    expect(none.status).toBe(422);
    expect((await none.json()).detail).toMatch(/^It can't fade like this: nothing of it is left/);
    for (const bad of [
      undefined,
      { ...on, layer: "gone" },
      { ...on, map: { ...on.map, width: 0 } },
    ])
      expect((await ask(LAND, { on: bad })).status).toBe(400);

    const maps = [{ id, width, height, layers: [{ ...own, path: TOWN, blend: LAND }] }];
    const sea = await post(P.blendSea, { view: id, ocean: {}, onOcean: [], maps });
    expect(await sea.json()).toEqual({ sea: null });
  }, 60_000);

  it("the sea of the ocean and of a map", async () => {
    const layer = (p: string, w: number, h: number) => ({ id: "base", path: p, x: 0, y: 0, width: w, height: h, blend: RECIPE }); // prettier-ignore
    const project = atlas();
    const sizes = new Map(project.maps.map((m) => [m.id, m]));
    const map = (id: string, p: string) => {
      const { width, height } = sizes.get(id)!;
      return { id, width, height, layers: [layer(p, width, height)] };
    };
    const maps = [map("quessaly-world", WORLD), map("skerrow-isles", ISLES)];
    const ask = async (view: string | null, some = maps) => {
      const res = await post(P.blendSea, { view, ocean: {}, onOcean: project.ocean!.onOcean, maps: some }); // prettier-ignore
      expect(res.status).toBe(200);
      return (await res.json()).sea;
    };
    const same = async (sea: { tint: { src: string } }, tint: { src: string }) => {
      expect({ ...sea.tint, src: "" }).toEqual({ ...tint, src: "" });
      const [made, built] = await Promise.all([
        pixels(Buffer.from(sea.tint.src.split(",")[1], "base64")),
        pixels(shippedFile(tint.src)),
      ]);
      expect(made.data.equals(built.data)).toBe(true);
    };
    const ocean = await ask(null);
    expect(ocean.color).toBe(project.ocean!.color);
    await same(ocean, project.ocean!.tint!);
    const isles = await ask("skerrow-isles", [maps[1]]);
    expect(isles.color).toBe(sizes.get("skerrow-isles")!.oceanColor);
    await same(isles, sizes.get("skerrow-isles")!.tint!);
  }, 60_000);
});

describe("what the server refuses", () => {
  it("any file that isn't a map image in the content folder", async () => {
    fs.writeFileSync(path.join(root, "outside.png"), fs.readFileSync(at(WORLD)));
    fs.writeFileSync(at("quessaly/loose.png"), fs.readFileSync(at(WORLD)));
    const outside = [
      "../outside.png",
      "quessaly/_atlas/images/../../../../outside.png",
      path.join(root, "outside.png"),
      "quessaly/loose.png",
      "quessaly/_atlas/world.yaml",
      "",
      undefined,
    ];
    for (const p of outside) {
      const res = await post(P.blendPicture, { path: p, blend: {} });
      const said = await res.json();
      expect([p, res.status, said.error]).toEqual([p, 403, "PathRefused"]);
      // A sentence that names the file.
      expect(said.detail).toMatch(/^The .*\.$/);
      if (p) expect(said.detail).toContain(p);
      const layers = [{ id: "a", path: p, x: 0, y: 0, width: 1, height: 1, blend: {} }];
      const maps = [{ id: "m", width: 1, height: 1, layers }];
      // Left out like a missing one: had it been read, there would be a colour.
      const sea = await post(P.blendSea, { view: "m", ocean: {}, onOcean: [], maps });
      expect([p, sea.status, await sea.json()]).toEqual([p, 200, { sea: null }]);
      // And it takes nothing from the maps beside it.
      layers.push({ ...layers[0], id: "b", path: ISLES });
      const both = await post(P.blendSea, { view: "m", ocean: {}, onOcean: [], maps });
      expect((await both.json()).sea?.color).toMatch(/^#/);
    }
  });

  it("a page of another site, and one that doesn't say where it is from", async () => {
    for (const headers of [{ Origin: "https://example.com" }, {}]) {
      const res = await post(P.blendPicture, { path: WORLD, blend: {} }, headers as never);
      expect(res.status).toBe(403);
    }
  });

  it("a recipe that couldn't be saved, a missing picture and a broken one, each in words", async () => {
    const ask = async (p: string, blend: unknown) => {
      const res = await post(P.blendPicture, { path: p, blend });
      return [res.status, (await res.json()).detail];
    };
    expect(await ask(WORLD, { trim: 4 })).toEqual([400, "blend.trim must be from 0 to 0.3, got 4"]);
    expect((await ask(WORLD, undefined))[0]).toBe(400);
    const gone = "quessaly/_atlas/images/gone.png";
    expect(await ask(gone, {})).toEqual([404, `The file ${gone} is missing.`]);
    fs.writeFileSync(at("quessaly/_atlas/images/broken.png"), "no picture");
    const [status, why] = await ask("quessaly/_atlas/images/broken.png", {});
    expect(status).toBe(422);
    expect(why).toMatch(/^This picture can't be read/);
    // One such picture leaves the sea of the others alone.
    const layer = (p: string) => ({ id: p, path: p, x: 0, y: 0, width: 9, height: 9, blend: {} });
    const maps = [{ id: "m", width: 9, height: 9, layers: [layer(gone), layer(ISLES)] }];
    const sea = await post(P.blendSea, { view: "m", ocean: {}, onOcean: [], maps });
    expect((await sea.json()).sea.color).toMatch(/^#/);
  }, 30_000);
});
