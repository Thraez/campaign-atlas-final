// @vitest-environment node
/**
 * R-122, engine 2: the editor's preview is what is built, to the pixel. Two
 * pictures lie on one map, so each one's water depends on the other.
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { QUICK_SIDE } from "../../../scripts/atlas/editor-routes/blend";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import type { AtlasProject } from "../../atlas/content/schema";
import { paintedMap, type PaintedOptions } from "../helpers/paintedMap";

const REPO = path.resolve(__dirname, "../../..");
const IMAGES = "quessaly/_atlas/images";
const ONE = { engine: 2, trim: 0.06 } as const;
const TWO = { engine: 2, fade: 0.2, glow: 0.8 } as const;

let root: string;
let server: http.Server;
let origin: string;
let atlas: AtlasProject;
const shipped = (src: string) => fs.readFileSync(path.join(root, ".atlas-campaigns/main/atlas", src.replace(/^atlas\//, ""))); // prettier-ignore

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-soft-routes-")));
  const at = (rel: string) => path.join(root, "content-next", rel);
  fs.cpSync(path.join(REPO, "content-next"), at(""), { recursive: true });
  for (const name of ["atlas.config.json", "atlas.next.config.json"])
    fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, name));
  const put = async (name: string, width: number, height: number, opts?: PaintedOptions) =>
    fs.writeFileSync(at(`${IMAGES}/${name}`), await sharp(paintedMap(width, height, opts).data, { raw: { width, height, channels: 4 } }).png().toBuffer()); // prettier-ignore
  await put("quessaly-world.png", 700, 460);
  await put("second.png", 400, 380, { sea: [30, 70, 80] });
  const yaml = at("quessaly/_atlas/world.yaml");
  const text = fs.readFileSync(yaml, "utf8");
  const next = text.replace(
    /^( *)- (\{[^\n]*src: images\/quessaly-world\.png, [^}]*?) \}/m,
    (_, pad: string, layer: string) =>
      `${pad}- ${layer}, blend: ${JSON.stringify(ONE)} }\n` +
      `${pad}- { id: second, src: images/second.png, x: 420, y: 60, width: 160, height: 152, blend: ${JSON.stringify(TWO)} }`,
  );
  expect(next).not.toBe(text);
  fs.writeFileSync(yaml, next);
  for (const k of ["log", "warn", "error"] as const)
    vi.spyOn(console, k).mockImplementation(() => {});
  const built = await runBuild({ player: true, strict: true }, root);
  vi.restoreAllMocks();
  expect(built, built.error).toMatchObject({ ok: true });
  atlas = JSON.parse(shipped("atlas/atlas.json").toString("utf8"));
  const router = createDevRouter(EDITOR_V2_ROUTES, root);
  server = http.createServer((req, res) => router(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  await new Promise((r) => (server ? server.close(r) : r(null)));
  fs.rmSync(root, { recursive: true, force: true });
});

const post = (route: string, body: unknown) =>
  fetch(origin + route, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify(body),
  });
const pixels = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const same = async (a: Buffer, b: Buffer) => {
  const [x, y] = await Promise.all([pixels(a), pixels(b)]);
  expect(x.info).toMatchObject({ width: y.info.width, height: y.info.height });
  expect(x.data.equals(y.data)).toBe(true);
};
const world = () => atlas.maps.find((m) => m.id === "quessaly-world")!;
const layers = () =>
  world().layers.map(({ id, x, y, width, height }, i) => ({
    id,
    path: `${IMAGES}/${["quessaly-world", "second"][i]}.png`,
    x,
    y,
    width,
    height,
    blend: [ONE, TWO][i],
  }));

it("each picture, with the other one on its map", async () => {
  const all = layers();
  expect(all).toHaveLength(2);
  for (const [i, l] of all.entries()) {
    const on = { layer: l.id, map: { width: world().width, layers: all } };
    const ask = (body: object) =>
      post(P.blendPicture, { path: l.path, blend: l.blend, on, ...body });
    const res = await ask({});
    expect(res.status).toBe(200);
    const made = Buffer.from(await res.arrayBuffer());
    await same(made, shipped(world().layers[i].src));
    // Alone it has another water, so it does look at the map.
    const alone = Buffer.from(await (await ask({ on: undefined })).arrayBuffer());
    expect((await pixels(alone)).data.equals((await pixels(made)).data)).toBe(false);
  }
  const l = all[0];
  const on = { layer: l.id, map: { width: world().width, layers: all } };
  const quick = await post(P.blendPicture, { path: l.path, blend: l.blend, on, quick: true });
  expect((await pixels(Buffer.from(await quick.arrayBuffer()))).info.width).toBe(QUICK_SIDE);
}, 60_000);

it("the sea of the map and of the ocean, with its grain", async () => {
  const size = { width: atlas.ocean!.width, height: atlas.ocean!.height };
  const { id, width, height } = world();
  const maps = [{ id, width, height, layers: layers() }];
  for (const [view, want, color] of [
    [id, world().tint!, world().oceanColor],
    [null, atlas.ocean!.tint!, atlas.ocean!.color],
  ] as const) {
    const res = await post(P.blendSea, { view, ocean: size, onOcean: atlas.ocean!.onOcean, maps });
    const { sea } = await res.json();
    expect(sea.color).toBe(color);
    const { src, grain, ...place } = sea.tint;
    expect(want).toMatchObject({ ...place, grain: { size: grain.size } });
    const inline = (s: string) => Buffer.from(s.split(",")[1], "base64");
    await same(inline(src), shipped(want.src));
    await same(inline(grain.src), shipped(want.grain!.src));
  }
}, 60_000);

it("refuses a map that isn't one, and never reads outside the content folder for it", async () => {
  const [l, other] = layers();
  const ask = (on: unknown) => post(P.blendPicture, { path: l.path, blend: l.blend, on });
  for (const on of [
    1,
    {},
    { layer: "a", map: { width: 1 } },
    { layer: "none", map: { width: 9, layers: [l] } },
  ])
    // prettier-ignore
    expect((await ask(on)).status).toBe(400);
  fs.writeFileSync(path.join(root, "outside.png"), shippedSecond());
  const on = (path_: string) => ({ layer: l.id, map: { width: 600, layers: [l, { ...other, path: path_ }] } }); // prettier-ignore
  const bytes = async (path_: string) => Buffer.from(await (await ask(on(path_))).arrayBuffer());
  // Left out like a missing one.
  const missing = await bytes(`${IMAGES}/none.png`);
  expect((await bytes("../outside.png")).equals(missing)).toBe(true);
  expect((await bytes(other.path)).equals(missing)).toBe(false);
}, 60_000);
const shippedSecond = () => fs.readFileSync(path.join(root, "content-next", IMAGES, "second.png"));
