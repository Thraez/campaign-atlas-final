// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { hashOf } from "../../../scripts/atlas/editor-routes/contentRoot";
import { TRASH_DIR } from "../../../scripts/atlas/editor-routes/image";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { releaseBuildLock, tryAcquireBuildLock } from "../../../scripts/atlas/buildLock";

let root: string;
let server: http.Server;
let origin: string;

const REPO = process.cwd();
const ATLAS = "_atlas/atlas.yaml";
const WORLD = "skerrow/_atlas/world.yaml";

const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-v2-")));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO, "atlas.next.config.json"),
    path.join(root, "atlas.next.config.json"),
  );
  const router = createDevRouter(EDITOR_V2_ROUTES, root);
  server = http.createServer((req, res) =>
    router(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(root, { recursive: true, force: true });
});

const get = (p: string) => fetch(origin + p);
const post = (p: string, body: unknown) =>
  fetch(origin + p, {
    method: "POST",
    headers: { Origin: origin },
    body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
  });
const write = (...files: { path: string; text: string | null; baseHash: string | null }[]) =>
  post(P.write, { files });
const upload = (world: string, name: string, buf: Buffer) =>
  post(`${P.image}?world=${world}&name=${encodeURIComponent(name)}`, buf);

describe("source and notes", () => {
  it("returns every source file with the hash of what is on disk", async () => {
    const body = await (await get(P.source)).json();
    expect(body.hosting).toBe("public");
    expect(body.folders).toEqual(["quessaly", "skerrow"]);
    expect(body.files.map((f: { path: string }) => f.path).sort()).toEqual([
      ATLAS,
      "_atlas/campaigns/main.yaml",
      "_atlas/campaigns/sandbox.yaml",
      "quessaly/_atlas/world.yaml",
      WORLD,
    ]);
    const w = body.files.find((f: { path: string }) => f.path === WORLD);
    expect(w).toMatchObject({ text: read(WORLD), hash: hashOf(read(WORLD)) });
  });

  it("lists notes; one without a visibility is dm", async () => {
    fs.writeFileSync(
      disk("skerrow/npcs/no-vis.md"),
      "---\nid: no-vis\ntype: npc\ntitle: No Vis\n---\nHi\n",
    );
    const { notes } = await (await get(P.notes)).json();
    expect(notes.find((n: { id: string }) => n.id === "no-vis")).toMatchObject({
      title: "No Vis",
      world: "skerrow",
      visibility: "dm",
    });
    expect(notes.length).toBe(13);
  });

  it("refuses a content root that isn't schema v2", async () => {
    fs.rmSync(disk(ATLAS));
    const r = await get(P.source);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("NotSchemaV2");
  });
});

describe("write", () => {
  it("saves files and answers with their new hashes", async () => {
    const old = read(ATLAS);
    const text = old.replace("width: 3000", "width: 3200");
    const r = await write({ path: ATLAS, text, baseHash: hashOf(old) });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ files: [{ path: ATLAS, hash: hashOf(text) }] });
    expect(read(ATLAS)).toBe(text);
    expect(fs.readdirSync(disk("_atlas")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("writes nothing when one of the files changed on disk", async () => {
    const old = read(ATLAS);
    const world = read(WORLD);
    const r = await write(
      { path: ATLAS, text: old.replace("3000", "3200"), baseHash: hashOf(old) },
      { path: WORLD, text: world + "\n", baseHash: hashOf("something else") },
    );
    expect(r.status).toBe(409);
    expect((await r.json()).paths).toEqual([WORLD]);
    expect(read(ATLAS)).toBe(old);
    expect(read(WORLD)).toBe(world);
  });

  it("writes nothing when the set would not build", async () => {
    const old = read(ATLAS);
    const r = await write({
      path: ATLAS,
      text: old.replace("map: skerrow-isles", "map: no-such-map"),
      baseHash: hashOf(old),
    });
    expect(r.status).toBe(422);
    expect((await r.json()).issues.length).toBeGreaterThan(0);
    expect(read(ATLAS)).toBe(old);
  });

  it("won't create over a file that exists", async () => {
    const r = await write({ path: WORLD, text: read(WORLD), baseHash: null });
    expect(r.status).toBe(409);
  });

  it.each([
    "../outside.yaml",
    "skerrow/npcs/the-tide-warden.md",
    "skerrow/_atlas/../../x/_atlas/world.yaml",
    "_dm/_atlas/world.yaml",
    "_atlas\\atlas.yaml",
    "_atlas/campaigns/../atlas.yaml",
    "/etc/_atlas/world.yaml",
  ])("refuses the path %s", async (p) => {
    const r = await write({ path: p, text: "x: 1", baseHash: null });
    expect(r.status).toBe(403);
  });

  it("answers 423 while a build holds the lock", async () => {
    expect(tryAcquireBuildLock()).toBe(true);
    try {
      expect((await write({ path: ATLAS, text: "", baseHash: null })).status).toBe(423);
    } finally {
      releaseBuildLock();
    }
  });
});

describe("map images", () => {
  const picture = () =>
    sharp({ create: { width: 40, height: 30, channels: 3, background: "#3a6" } });

  it("stores a PNG without its metadata and with the same pixels", async () => {
    const buf = await picture()
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .png()
      .toBuffer();
    const r = await upload("skerrow", "My Map (2).PNG", buf);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({
      path: "skerrow/_atlas/images/my-map-2.png",
      src: "images/my-map-2.png",
      width: 40,
      height: 30,
    });
    const saved = fs.readFileSync(disk(body.path));
    expect(hashOf(saved)).toBe(body.hash);
    expect(saved.includes("secret-owner")).toBe(false);
    expect(await sharp(saved).raw().toBuffer()).toEqual(await sharp(buf).raw().toBuffer());
    const back = await get(`${P.image}?path=${encodeURIComponent(body.path)}`);
    expect(back.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await back.arrayBuffer())).toEqual(saved);
  });

  it("strips a JPEG named .png and stores it as .jpg", async () => {
    const buf = await picture()
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .jpeg()
      .toBuffer();
    const body = await (await upload("skerrow", "photo.png", buf)).json();
    expect(body.src).toBe("images/photo.jpg");
    expect(fs.readFileSync(disk(body.path)).includes("secret-owner")).toBe(false);
  });

  it("never overwrites: a clashing name gets a suffix", async () => {
    const before = fs.readFileSync(disk("skerrow/_atlas/images/hookhaven.png"));
    const body = await (
      await upload("skerrow", "hookhaven.png", await picture().png().toBuffer())
    ).json();
    expect(body.src).toBe("images/hookhaven-2.png");
    expect(fs.readFileSync(disk("skerrow/_atlas/images/hookhaven.png"))).toEqual(before);
  });

  it("refuses what isn't a map image", async () => {
    expect((await upload("skerrow", "x.png", Buffer.from("hello"))).status).toBe(400);
    expect(
      (
        await upload(
          "skerrow",
          "x.png",
          Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>"),
        )
      ).status,
    ).toBe(400);
    expect((await upload("..", "x.png", await picture().png().toBuffer())).status).toBe(403);
    expect(
      (await get(`${P.image}?path=${encodeURIComponent("skerrow/npcs/the-tide-warden.md")}`))
        .status,
    ).toBe(403);
    expect(
      (await get(`${P.image}?path=${encodeURIComponent("../_atlas/images/a.png")}`)).status,
    ).toBe(403);
  });

  it("moves an image to the trash and back, by hash", async () => {
    const rel = "skerrow/_atlas/images/hookhaven.png";
    const bytes = fs.readFileSync(disk(rel));
    const hash = hashOf(bytes);
    expect((await post(P.imageTrash, { path: rel, hash: hashOf("other") })).status).toBe(409);
    expect(fs.existsSync(disk(rel))).toBe(true);

    expect((await post(P.imageTrash, { path: rel, hash })).status).toBe(200);
    expect(fs.existsSync(disk(rel))).toBe(false);
    expect(fs.readdirSync(path.join(root, TRASH_DIR))).toHaveLength(1);
    // A retry is fine.
    expect((await post(P.imageTrash, { path: rel, hash })).status).toBe(200);

    expect((await post(P.imageTrash, { path: rel, hash, restore: true })).status).toBe(200);
    expect(fs.readFileSync(disk(rel))).toEqual(bytes);
  });

  it("brings back an image that has been in the trash for months", async () => {
    const rel = "skerrow/_atlas/images/hookhaven.png";
    const bytes = fs.readFileSync(disk(rel));
    const hash = hashOf(bytes);
    await post(P.imageTrash, { path: rel, hash });
    const dir = path.join(root, TRASH_DIR);
    const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    fs.utimesSync(path.join(dir, fs.readdirSync(dir)[0]), old, old);
    expect((await post(P.imageTrash, { path: rel, hash, restore: true })).status).toBe(200);
    expect(fs.readFileSync(disk(rel))).toEqual(bytes);
  });

  it("doesn't give a new image the name of one in the trash", async () => {
    const rel = "skerrow/_atlas/images/hookhaven.png";
    await post(P.imageTrash, { path: rel, hash: hashOf(fs.readFileSync(disk(rel))) });
    const r = await upload("skerrow", "hookhaven.png", await picture().png().toBuffer());
    expect((await r.json()).src).toBe("images/hookhaven-2.png");
  });
});

describe("a world's files", () => {
  it("lists its images and sounds, and names the sounds it can't use", async () => {
    fs.writeFileSync(disk("quessaly/_atlas/audio/Deep Drums.ogg"), "x");
    const body = await (await get(`${P.files}?world=quessaly`)).json();
    expect(body.images).toContain("images/quessaly-world.png");
    expect(body.audio).toEqual(["audio/frog-chorus.ogg", "audio/reed-whisper.ogg"]);
    expect(body.unusableAudio).toEqual(["Deep Drums.ogg"]);
    expect((await get(`${P.files}?world=_dm`)).status).toBe(403);
    expect((await get(`${P.files}?world=../..`)).status).toBe(403);
  });

  it("serves a sound, and nothing else", async () => {
    const at = (p: string) => get(`${P.audio}?path=${encodeURIComponent(p)}`);
    const r = await at("quessaly/_atlas/audio/frog-chorus.ogg");
    expect(r.headers.get("content-type")).toBe("audio/ogg");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(
      fs.readFileSync(disk("quessaly/_atlas/audio/frog-chorus.ogg")),
    );
    expect((await at("quessaly/_atlas/audio/none.ogg")).status).toBe(404);
    for (const p of [
      "quessaly/_atlas/world.yaml",
      "quessaly/_atlas/audio/../world.yaml",
      "quessaly/_dm/audio/x.ogg",
      "../secrets/_atlas/audio/x.ogg",
    ]) {
      expect((await at(p)).status, p).toBe(403);
    }
  });
});

describe("player keys", () => {
  const KEYS = "quessaly/_dm/character-keys.yaml";
  const load = (world: string) => get(`${P.keys}?world=${encodeURIComponent(world)}`);
  const save = (body: unknown) => post(P.keys, body);

  it("saves, reads back, and refuses a stale save", async () => {
    expect(await (await load("quessaly")).json()).toEqual({ text: null });
    const text = "Nib: k3y\n";
    expect((await save({ world: "quessaly", text, baseHash: null })).status).toBe(200);
    const r = await load("quessaly");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ text });
    expect((await save({ world: "quessaly", text: "A: b\n", baseHash: null })).status).toBe(409);
    expect(read(KEYS)).toBe(text);
    expect(fs.readdirSync(disk("quessaly/_dm")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    // Nor do they turn up in what the editor loads.
    expect(await (await get(P.source)).text()).not.toContain("k3y");
    expect(await (await get(P.notes)).text()).not.toContain("k3y");
  });

  it("refuses other places, and text that would lose a key", async () => {
    for (const world of ["", "nowhere", "_atlas", "..", "quessaly/../skerrow"]) {
      expect((await load(world)).status, world).toBe(403);
      expect((await save({ world, text: "A: b\n", baseHash: null })).status, world).toBe(403);
    }
    for (const text of ["A: [b]\n", "- a\n", "A: 'b", 5]) {
      expect((await save({ world: "quessaly", text, baseHash: null })).status).toBe(400);
    }
    expect((await save({ world: "quessaly", text: "A: b\n" })).status).toBe(400);
    expect(fs.existsSync(disk(KEYS))).toBe(false);
  });

  it("waits for a build that is running", async () => {
    expect(tryAcquireBuildLock()).toBe(true);
    try {
      expect((await save({ world: "quessaly", text: "A: b\n", baseHash: null })).status).toBe(423);
    } finally {
      releaseBuildLock();
    }
  });

  it("git ignores the file and what a broken save leaves", () => {
    for (const f of [KEYS, `${KEYS}.tmp`]) {
      const r = spawnSync("git", ["check-ignore", "-q", `content-next/${f}`], { cwd: REPO });
      expect(r.status, f).toBe(0);
    }
  });
});
