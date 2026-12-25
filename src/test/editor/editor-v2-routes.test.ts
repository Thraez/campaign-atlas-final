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
    "skerrow/_dm/the-tide-warden.md",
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

const MIRA = "skerrow/npcs/mira.md";
const note = (top: string, body = "Hi.\n") => `---\n${top}\n---\n\n${body}`;
const refused = async (r: Response) => ({ status: r.status, ...(await r.json()) });

describe("notes", () => {
  beforeEach(() => {
    fs.writeFileSync(disk(MIRA), note("title: Mira\natlas:\n  type: npc\n  odd: 1"));
  });

  it("gives a note's whole text, and only a note's", async () => {
    const r = await get(`${P.note}?path=${MIRA}`);
    expect(await r.json()).toEqual({ path: MIRA, text: read(MIRA), hash: hashOf(read(MIRA)) });
    for (const p of [
      "",
      ATLAS,
      WORLD,
      "../package.json",
      "skerrow/../../x.md",
      "README.md",
      "nowhere/npcs/a.md",
      "skerrow/archive/a.md",
      "skerrow/_atlas/a.md",
      "skerrow\\npcs\\mira.md",
    ]) {
      expect((await get(`${P.note}?path=${encodeURIComponent(p)}`)).status, p).toBe(403);
    }
    expect((await get(`${P.note}?path=skerrow/npcs/gone.md`)).status).toBe(404);
    fs.writeFileSync(disk(MIRA), Buffer.from([0x2d, 0xe9, 0x0a]));
    expect(await refused(await get(`${P.note}?path=${MIRA}`))).toMatchObject({
      status: 422,
      error: "NotText",
    });
  });

  it("lists a note with broken properties instead of failing", async () => {
    fs.writeFileSync(disk(MIRA), note("title: ["));
    const { notes } = await (await get(P.notes)).json();
    expect(notes.find((n: { path: string }) => n.path === MIRA)).toMatchObject({
      visibility: "dm",
      secret: true,
    });
  });

  it("writes a note and a pin together, or neither", async () => {
    const yaml = read(WORLD);
    const text = note("title: Mira the Bold");
    const files = [
      { path: MIRA, text, baseHash: hashOf(read(MIRA)) },
      { path: WORLD, text: yaml + "\n", baseHash: "sha256:old" },
    ];
    const r = await refused(await write(...files));
    expect(r).toMatchObject({ status: 409, paths: [WORLD] });
    expect(read(MIRA)).not.toBe(text);
    files[1].baseHash = hashOf(yaml);
    expect((await write(...files)).status).toBe(200);
    expect(read(MIRA)).toBe(text);
  });

  it("refuses to save over a note changed on disk, or create over one", async () => {
    const text = note("title: Mine");
    for (const baseHash of ["sha256:old", null]) {
      expect(await refused(await write({ path: MIRA, text, baseHash }))).toMatchObject({
        status: 409,
        paths: [MIRA],
      });
    }
  });

  it("refuses paths that aren't a note's", async () => {
    for (const p of [
      "skerrow/../../out.md",
      "../out.md",
      "skerrow/_atlas/a.md",
      "skerrow/archive/a.md",
      "skerrow/_dm/a.md",
      "nowhere/a.md",
      "skerrow/npcs/a.txt",
      "skerrow/npcs/a.md:x.md",
      "skerrow/npcs/nul.md",
      "C:/skerrow/a.md",
    ]) {
      const r = await write({ path: p, text: note("title: Out"), baseHash: null });
      expect(r.status, p).toBe(403);
    }
  });

  it("refuses what the build would refuse", async () => {
    const baseHash = hashOf(read(MIRA));
    const cases: [string, string][] = [
      [note("title: ["), "InvalidNote"],
      [note("title: Mira", "%% open"), "InvalidNote"],
      [note("title: Mira\natlas: { visibility: all }"), "InvalidNote"],
      [note("title: M\natlas: { visibility: player }", "[x](notes/a.md)"), "InvalidNote"],
      [note("title: M\natlas: { visibility: player, images: [images/no.png] }"), "NoPicture"],
      [note("title: M\natlas: { visibility: player, images: [../x.png] }"), "NoPicture"],
      [note("title: Mira\natlas: { id: hookhaven }"), "DuplicateId"],
      [note("title: Mira\natlas: { source: vault }"), "Synced"],
    ];
    const ids = (await (await get(P.notes)).json()).notes.map((n: { id: string }) => n.id);
    cases[6][0] = note(`title: Mira\natlas: { id: ${ids.find((i: string) => i !== "mira")} }`);
    for (const [text, error] of cases) {
      const r = await refused(await write({ path: MIRA, text, baseHash }));
      expect(r, text).toMatchObject({ status: 422, error, paths: [MIRA] });
    }
    expect(hashOf(read(MIRA))).toBe(baseHash);
  });

  it("never writes or deletes a note from the vault", async () => {
    fs.mkdirSync(path.join(root, ".local-atlas"));
    const map = path.join(root, ".local-atlas/sync-map.json");
    fs.writeFileSync(map, JSON.stringify({ "NPCs/Mira.md": { id: "mira", type: "npc" } }));
    const { notes } = await (await get(P.notes)).json();
    expect(notes.find((n: { id: string }) => n.id === "mira").synced).toBe(true);
    const baseHash = hashOf(read(MIRA));
    for (const text of [null, note("title: Mira\natlas: { id: other }")]) {
      expect(await refused(await write({ path: MIRA, text, baseHash }))).toMatchObject({
        status: 422,
        error: "Synced",
      });
    }
    // A record nobody can read may say anything: save no note until it is right.
    fs.writeFileSync(map, "{");
    const r = await write({ path: MIRA, text: note("title: Mira"), baseHash });
    expect(await refused(r)).toMatchObject({ status: 422, error: "SyncMapUnreadable" });
    expect(hashOf(read(MIRA))).toBe(baseHash);
  });

  it("moves a deleted note to the archive, and takes the copy out when it is back", async () => {
    const text = read(MIRA);
    fs.mkdirSync(disk("skerrow/archive"));
    // In other letters: Windows sees one file there, Linux two (R-102).
    fs.writeFileSync(disk("skerrow/archive/Mira.md"), "An older one.");
    expect((await write({ path: MIRA, text: null, baseHash: hashOf(text) })).status).toBe(200);
    expect(fs.existsSync(disk(MIRA))).toBe(false);
    expect(read("skerrow/archive/mira-2.md")).toBe(text);
    expect((await write({ path: MIRA, text, baseHash: null })).status).toBe(200);
    expect(read(MIRA)).toBe(text);
    expect(fs.readdirSync(disk("skerrow/archive"))).toEqual(["Mira.md"]);
  });

  // A name in such a folder is free: the search for one must end (R-102).
  it("archives, and makes a note, in a folder spelled with capitals", async () => {
    const text = read(MIRA);
    fs.mkdirSync(disk("skerrow/Archive"));
    expect((await write({ path: MIRA, text: null, baseHash: hashOf(text) })).status).toBe(200);
    expect(read("skerrow/archive/mira.md")).toBe(text);
    expect((await write({ path: MIRA, text, baseHash: null })).status).toBe(200);
    expect(read(MIRA)).toBe(text);
    fs.mkdirSync(disk("skerrow/Beasts"));
    const eel = { path: "skerrow/beasts/eel.md", text: note("title: Eel"), baseHash: null };
    expect((await write(eel)).status).toBe(200);
  });

  it("lists a world's pictures", async () => {
    fs.writeFileSync(disk("skerrow/_atlas/images/notes.txt"), "x");
    const { images } = await (await get(`${P.images}?world=skerrow`)).json();
    expect(images.length).toBeGreaterThan(0);
    expect(images.every((i: string) => /^images\/.+\.(png|jpe?g|webp)$/.test(i))).toBe(true);
    expect((await get(`${P.images}?world=..`)).status).toBe(403);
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

  it("won't put a picture beside one whose name differs only in letter case (R-102)", async () => {
    const png = fs.readFileSync(disk("skerrow/_atlas/images/hookhaven.png"));
    fs.writeFileSync(disk("skerrow/_atlas/images/Bay.png"), png);
    expect((await (await upload("skerrow", "bay.png", png)).json()).src).toBe("images/bay-2.png");
  });

  it("takes a picture in a folder spelled with capitals", async () => {
    const png = fs.readFileSync(disk("skerrow/_atlas/images/hookhaven.png"));
    fs.rmSync(disk("quessaly/_atlas/images"), { recursive: true, force: true });
    fs.mkdirSync(disk("quessaly/_atlas/Images"));
    expect((await (await upload("quessaly", "bay.png", png)).json()).src).toBe("images/bay.png");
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
      (await get(`${P.image}?path=${encodeURIComponent("skerrow/_dm/the-tide-warden.md")}`)).status,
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

  it("with ifUnused, refuses an image that a note or a map on disk still uses", async () => {
    const trash = (rel: string) =>
      post(P.imageTrash, { path: rel, hash: hashOf(fs.readFileSync(disk(rel))), ifUnused: true });
    const onMap = await trash("skerrow/_atlas/images/hookhaven.png");
    expect(onMap.status).toBe(422);
    expect((await onMap.json()).detail).toContain("Hookhaven");
    const spare = "skerrow/_atlas/images/spare.png";
    fs.copyFileSync(disk("skerrow/_atlas/images/hookhaven.png"), disk(spare));
    const note = disk("skerrow/npcs/spare-hand.md");
    const refused = async (text: string) => {
      fs.writeFileSync(note, text);
      const r = await trash(spare);
      expect(r.status).toBe(422);
      expect(fs.existsSync(disk(spare))).toBe(true);
    };
    await refused("---\ntitle: Spare Hand\n---\n\n%% ![[Spare.png]] %%\n");
    await refused("---\ntitle: Spare Hand\natlas:\n  images: [images/spare.png]\n---\n");
    // Its properties can't be read, but they name the file.
    await refused("---\ntitle: [Spare\natlas:\n  images: [images/spare.png]\n---\n");
    fs.writeFileSync(note, "---\ntitle: Spare Hand\n---\n");
    const world = read(WORLD);
    fs.writeFileSync(disk(WORLD), "schemaVersion: [");
    expect((await trash(spare)).status).toBe(422);
    fs.writeFileSync(disk(WORLD), world);
    expect((await trash(spare)).status).toBe(200);
    expect(fs.existsSync(disk(spare))).toBe(false);
  });

  it("serves a small preview and leaves the image as it is", async () => {
    const rel = "quessaly/_atlas/images/quessaly-world.png";
    const before = fs.readFileSync(disk(rel));
    const names = () => fs.readdirSync(path.dirname(disk(rel)));
    const were = names();
    const r = await get(`${P.image}?path=${rel}&small=1`);
    expect(r.headers.get("content-type")).toBe("image/webp");
    const meta = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(256);
    expect(fs.readFileSync(disk(rel))).toEqual(before);
    expect(names()).toEqual(were);
    expect((await get(`${P.image}?path=quessaly/_atlas/world.yaml&small=1`)).status).toBe(403);
    // No preview can be made of this one: the file itself comes.
    fs.writeFileSync(disk(rel), "not an image");
    const whole = await get(`${P.image}?path=${rel}&small=1`);
    expect(whole.headers.get("content-type")).toBe("image/png");
    expect(await whole.text()).toBe("not an image");
  });

  it("a picture can be deleted after its small preview was shown", async () => {
    // Windows won't delete a file that the image library still has open.
    const big = sharp({ create: { width: 1500, height: 900, channels: 3, background: "#3a6" } });
    const files = {
      "a.png": await big.clone().png().toBuffer(),
      "b.jpg": await big.clone().jpeg().toBuffer(),
      "c.webp": await big.clone().webp().toBuffer(),
    };
    for (const [name, bytes] of Object.entries(files)) {
      const { path: rel, hash } = await (await upload("skerrow", name, bytes)).json();
      const r = await get(`${P.image}?path=${rel}&small=1`);
      expect(r.headers.get("content-type")).toBe("image/webp");
      await r.arrayBuffer();
      const gone = await post(P.imageTrash, { path: rel, hash, ifUnused: true });
      expect([name, gone.status]).toEqual([name, 200]);
      expect(fs.existsSync(disk(rel))).toBe(false);
    }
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
    expect(body.sizes["images/quessaly-world.png"]).toBe(
      fs.statSync(disk("quessaly/_atlas/images/quessaly-world.png")).size,
    );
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

  it("saves the keys in a folder spelled with capitals", async () => {
    fs.rmSync(disk("quessaly/_dm"), { recursive: true, force: true });
    fs.mkdirSync(disk("quessaly/_DM"));
    expect((await save({ world: "quessaly", text: "A: b\n", baseHash: null })).status).toBe(200);
  });

  it("makes no second keys file beside one in other letters (R-102)", async () => {
    fs.mkdirSync(disk("quessaly/_dm"), { recursive: true });
    fs.writeFileSync(disk("quessaly/_dm/Character-Keys.yaml"), "Nib: k3y\n");
    expect((await save({ world: "quessaly", text: "A: b\n", baseHash: null })).status).toBe(409);
    expect(read("quessaly/_dm/Character-Keys.yaml")).toBe("Nib: k3y\n");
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
