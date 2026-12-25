// @vitest-environment node
/**
 * The new editor's Sync and Paste notes on disk (R-65): an invented vault and
 * a copy of the test world, both in temporary folders. `loadAtlasModel` reads
 * the result, so what an import writes is what the build accepts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { run as checkVaultContent } from "../../../scripts/check-vault-content";
import { loadAtlasModel } from "../../../scripts/atlas/loadAtlasModel";
import type { ImportCheck, ImportLine, ImportResult } from "@/atlas/sync/importLine";
import { listVersions, openVersion } from "../../../scripts/atlas/editor-history/versions";
import { readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import { chooseFolders } from "../helpers/vaultFolders";

let tmp: string;
let root: string;
let vault: string;
let server: http.Server;
let origin: string;

const REPO = process.cwd();
const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");
const CONFIG = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
const WORLD = "quessaly/_atlas/world.yaml";
const PIP = "03_Entities/People/Pip Sorrel.md";
const PIP_FILE = "quessaly/npcs/pip-sorrel.md";
const TIDES = "01_Lore/The Quiet Tides.md";
const TIDES_FILE = "quessaly/lore/the-quiet-tides.md";

const inVault = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const setHosting = (hosting: string, files = ["atlas.config.json", "atlas.next.config.json"]) => {
  for (const f of files) {
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO, f), "utf8"));
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting }));
  }
};
const syncMap = () => {
  const file = path.join(root, ".local-atlas", "sync-map.json");
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, "utf8")).worlds.quessaly ?? {};
};
/** Every file under the content root, to compare before and after. */
const snapshot = () =>
  Object.fromEntries(
    fs
      .readdirSync(disk(""), { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => {
        const abs = path.join(d.parentPath, d.name);
        return [path.relative(disk(""), abs), fs.readFileSync(abs).toString("base64")];
      }),
  );

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-import-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.mkdirSync(root);
  fs.mkdirSync(vault);
  fs.cpSync(path.join(REPO, "content-next"), disk(""), { recursive: true });
  chooseFolders(disk(""));
  setHosting("private");
  // The live content is still v1, so the new editor works on the test world.
  fs.mkdirSync(path.join(root, "content"));
  fs.writeFileSync(path.join(root, "content", "world.yaml"), "world: {}\n");
  inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSells rope by the ell.\n");
  inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nThey come in twice.\n");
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
  fs.rmSync(tmp, { recursive: true, force: true });
});

const post = async (p: string, body: unknown) => {
  const r = await fetch(origin + p, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const target = (over = {}) => ({
  world: "quessaly",
  vault: { root: vault, folders: [], ignore: [] },
  ...over,
});
const check = async (req: unknown = target()): Promise<ImportCheck> => {
  const r = await post(P.importCheck, req);
  expect(r.body).not.toHaveProperty("error");
  return r.body;
};
const commit = (lines: ImportLine[], req: object = target()) =>
  post(P.import, { ...req, picks: lines.map(({ key, stamp }) => ({ key, stamp })) });
/** Check, then write the lines `pick` keeps (the ticked ones). */
const sync = async (pick = (l: ImportLine) => l.ticked, req = target()): Promise<ImportResult> => {
  const r = await commit((await check(req)).lines.filter(pick), req);
  expect(r).toMatchObject({ status: 200 });
  return r.body;
};
const line = (c: ImportCheck, key: string) => c.lines.find((l) => l.key === key)!;
const undo = (id: string, way = true) => post(P.importUndo, { id, undo: way });
const builds = () => loadAtlasModel(disk(""), CONFIG);

describe("Sync", () => {
  it("lists new notes with the folder rule's visibility and writes nothing", async () => {
    const before = snapshot();
    const c = await check();
    expect(c.lines).toHaveLength(2);
    expect(line(c, PIP)).toMatchObject({
      what: "new",
      title: "Pip Sorrel",
      type: "npc",
      path: PIP_FILE,
      visibility: "dm",
      ticked: true,
    });
    expect(line(c, TIDES)).toMatchObject({ path: TIDES_FILE, visibility: "player", ticked: true });
    expect(snapshot()).toEqual(before);
    // Only what it saw in the vault, which git ignores (R-118).
    expect(fs.readdirSync(path.join(root, ".local-atlas"))).toEqual(["vault-memory.json"]);
  });

  it("writes the ticked notes, leaves world.yaml alone, and has nothing to do the second time", async () => {
    const world = read(WORLD);
    const r = await sync();
    expect(r).toMatchObject({ created: 2, updated: 0, run: { kind: "sync", count: 2 } });
    expect(read(PIP_FILE)).toContain("visibility: dm");
    expect(read(PIP_FILE)).toContain("source: vault");
    expect(read(TIDES_FILE)).toContain("visibility: player");
    expect(read(WORLD)).toBe(world);
    expect(Object.keys(syncMap()).sort()).toEqual([TIDES, PIP]);
    const again = await check();
    expect(again).toMatchObject({ lines: [], unchanged: 2 });
  });

  it("never writes a pin into a note, and the build reads the result", async () => {
    inVault(
      PIP,
      "---\ntitle: Pip Sorrel\natlas:\n  type: npc\n  x: 4\n  y: 5\n  placements:\n    - mapId: main\n      x: 4\n      y: 5\n  images: [portrait.png]\n---\nHi ![[nowhere.png]]\n",
    );
    const r = await sync();
    expect(r.skippedImages).toBe(2);
    expect(read(PIP_FILE)).not.toMatch(/placements|x: 4|portrait|nowhere/);
    expect(() => builds()).not.toThrow();
  });

  it("copies a picture into the world's folder and takes it back on undo", async () => {
    const png = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#a33" },
    })
      .png()
      .toBuffer();
    inVault("03_Entities/People/portrait.png", png);
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\n![[portrait.png|200]]\n");
    const before = snapshot();
    const r = await sync();
    expect(r.skippedImages).toBe(0);
    expect(read(PIP_FILE)).toContain("![[pip-sorrel-1.webp]]");
    const image = disk("quessaly/_atlas/images/pip-sorrel-1.webp");
    expect(fs.existsSync(image)).toBe(true);
    expect((await undo(r.run.id)).status).toBe(200);
    expect(snapshot()).toEqual(before);
    expect((await undo(r.run.id, false)).status).toBe(200);
    expect(fs.existsSync(image)).toBe(true);
  });

  it("never copies a picture from a folder Sync skips", async () => {
    inVault("10_DMNotesAndSecrets/lair.png", Buffer.from("x"));
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\n![[lair.png]]\n");
    expect((await sync()).skippedImages).toBe(1);
    expect(read(PIP_FILE)).not.toContain("lair");
  });

  it("skips the folders and files on the DM's list, by plain name too", async () => {
    inVault("03_Entities/Old ideas/Bel.md", "---\ntitle: Bel\n---\nHm.\n");
    const with_ = (...ignore: string[]) =>
      check(target({ vault: { root: vault, folders: [], ignore } }));
    expect((await with_()).lines).toHaveLength(3);
    expect((await with_("old ideas")).lines.map((l) => l.key).sort()).toEqual([TIDES, PIP]);
    expect((await with_("Pip Sorrel", "01_Lore/")).lines.map((l) => l.id)).toEqual(["bel"]);
    expect((await with_("**/*sorrel*", "Old")).lines).toHaveLength(2);
  });

  it("brings a new note in with the type, visibility and folder the DM chose", async () => {
    const req = target({
      choices: { [PIP]: { type: "faction", visibility: "player", folder: "factions" } },
    });
    const c = await check(req);
    expect(line(c, PIP)).toMatchObject({
      type: "faction",
      visibility: "player",
      path: "quessaly/factions/pip-sorrel.md",
    });
    expect(line(c, TIDES)).toMatchObject({ path: TIDES_FILE });
    // What was shown for other choices can't be written with these.
    const was = (await check()).lines.filter((l) => l.key === PIP);
    expect((await commit(was, req)).status).toBe(409);
    await sync((l) => l.key === PIP, req);
    const text = read("quessaly/factions/pip-sorrel.md");
    expect(text).toMatch(/type: faction/);
    expect(text).toMatch(/visibility: player/);
    // The folder still says DM only, as it did when the DM chose: new text just comes in.
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSold out.\n");
    expect(line(await check(), PIP)).toMatchObject({ visibility: "player", ticked: true });
    // The note itself now says DM only, so that has to be looked at.
    inVault(PIP, "---\ntitle: Pip Sorrel\natlas: { visibility: dm }\n---\nSold out.\n");
    // The vault never showed it: the DM did, here. So the DM decides.
    expect(line(await check(), PIP)).toMatchObject({
      hold: "vault-more-secret",
      visibility: "dm",
      ticked: false,
    });
    // Edited here too: then the text here would be lost, and the DM looks.
    fs.writeFileSync(
      disk("quessaly/factions/pip-sorrel.md"),
      text.replace("Sold", "Not sold") + "\nMine.\n",
    );
    expect(line(await check(), PIP)).toMatchObject({ localEdits: true, ticked: false });
  });

  it("takes no choice for a note the atlas has, nor a folder outside the world", async () => {
    const out = await check(target({ choices: { [PIP]: { folder: "../skerrow" } } }));
    expect(line(out, PIP)).toMatchObject({ hold: "bad-folder", canTick: false });
    await sync();
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSold out.\n");
    const choices = { [PIP]: { visibility: "player", folder: "lore" } };
    expect(line(await check(target({ choices })), PIP)).toMatchObject({
      visibility: "dm",
      path: PIP_FILE,
    });
  });

  it("updates a changed note and says who sees it now", async () => {
    await sync();
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSells twine now.\n");
    const c = await check();
    expect(line(c, PIP)).toMatchObject({ what: "update", was: "dm", visibility: "dm" });
    expect(await sync()).toMatchObject({ created: 0, updated: 1 });
    expect(read(PIP_FILE)).toContain("twine");
  });

  it("follows a renamed note, keeps its file, and only the sync map changes", async () => {
    await sync();
    const before = snapshot();
    fs.renameSync(path.join(vault, PIP), path.join(vault, "03_Entities/People/Pip.md"));
    const c = await check();
    expect(c.lines).toHaveLength(1);
    expect(c.lines[0]).toMatchObject({ what: "rename", renamedFrom: PIP, ticked: true });
    expect(await sync()).toMatchObject({ renamed: 1, created: 0 });
    expect(snapshot()).toEqual(before);
    expect(Object.keys(syncMap()).sort()).toEqual([TIDES, "03_Entities/People/Pip.md"]);
    expect((await check()).lines).toEqual([]);
  });

  it("renames a note whose title is its file name, under the same id", async () => {
    inVault("03_Entities/Old Barn.md", "Leans to the left.\n");
    await sync();
    fs.renameSync(
      path.join(vault, "03_Entities/Old Barn.md"),
      path.join(vault, "03_Entities/Red Barn.md"),
    );
    const c = await check();
    expect(c.lines[0]).toMatchObject({ what: "rename", title: "Red Barn", id: "old-barn" });
    await sync();
    expect(read("quessaly/lore/old-barn.md")).toMatch(/title: Red Barn[\s\S]*id: old-barn/);
    expect(syncMap()).not.toHaveProperty(["03_Entities/Old Barn.md"]);
  });

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd: root },
    );
  const github = () => path.join(tmp, "github.git");
  const publish = () => {
    git("init", "-q");
    git("init", "-q", "--bare", github());
    git("remote", "add", "origin", github());
    git("add", "content-next");
    git("commit", "-q", "--no-verify", "-m", "published");
    git("push", "-q", "origin", "HEAD:refs/heads/main");
  };
  const PASTE = {
    world: "quessaly",
    drafts: [{ key: "a", filename: "A pasted one.md", text: "Hm.\n", folder: "lore" }],
  };
  const BARN = "01_Lore/Old Barn.md";
  const RED = "01_Lore/Red Barn.md";
  const rename = () => fs.renameSync(path.join(vault, BARN), path.join(vault, RED));

  it("gives a renamed note that was never published an id of its new name", async () => {
    publish();
    inVault(BARN, "Leans to the left.\n");
    await sync();
    const before = snapshot();
    rename();
    const c = await check();
    expect(line(c, RED)).toMatchObject({ what: "rename", title: "Red Barn" });
    expect(line(c, RED)).not.toHaveProperty("keepsId");
    const { run } = await sync();
    const { notes } = builds();
    expect(notes.find((n) => n.note.title === "Red Barn")!.note.id).toBe("red-barn");
    expect(notes.some((n) => n.note.id === "old-barn")).toBe(false);
    expect(read("quessaly/lore/old-barn.md")).not.toMatch(/formerIds|id: old-barn/);
    expect(syncMap()[RED].id).toBe("red-barn");
    expect((await check()).lines).toEqual([]);
    await undo(run.id);
    expect(snapshot()).toEqual(before);
  });

  it("says why a renamed note keeps the id of its old name", async () => {
    inVault(BARN, "Leans to the left.\n");
    await sync();
    const world = read(WORLD);
    // Published: players may have a link to it.
    publish();
    rename();
    expect(line(await check(), RED)).toMatchObject({ id: "old-barn", keepsId: "online" });
    // Only something in the atlas points at it.
    git("rm", "-q", "--cached", "content-next/quessaly/lore/old-barn.md");
    git("commit", "-q", "--no-verify", "-m", "not published");
    git("push", "-q", "origin", "HEAD:refs/heads/main");
    fs.writeFileSync(disk(WORLD), world.replace(/note: [\w-]+/, "note: old-barn"));
    expect(line(await check(), RED)).toMatchObject({ keepsId: "used" });
    await sync();
    expect(read("quessaly/lore/old-barn.md")).toContain("id: old-barn");
  });

  describe("a renamed note this computer doesn't know to be online", () => {
    const BARN_FILE = "content-next/quessaly/lore/old-barn.md";
    /** The note is on a publish branch on GitHub, and this computer is on another one without it. */
    const onBranch = async () => {
      publish();
      git("branch", "-q", "start");
      inVault(BARN, "Leans to the left.\n");
      await sync();
      git("switch", "-q", "-c", "publish/1");
      git("add", BARN_FILE);
      git("commit", "-q", "--no-verify", "-m", "publish");
      git("push", "-q", "origin", "publish/1");
      git("symbolic-ref", "HEAD", "refs/heads/start");
      git("reset", "-q");
      rename();
    };
    const keeps = async () => line(await check(), RED).keepsId;

    it("keeps its id after the merge on GitHub, which nothing here fetched", async () => {
      await onBranch();
      git("push", "-q", "origin", "publish/1:main");
      git("update-ref", "refs/remotes/origin/main", "start");
      git("update-ref", "-d", "refs/remotes/origin/publish/1");
      expect(await keeps()).toBe("online");
      await sync();
      expect(read("quessaly/lore/old-barn.md")).toContain("id: old-barn");
    });

    it("keeps its id while its publish branch waits for the merge", async () => {
      await onBranch();
      expect(await keeps()).toBe("online");
    });

    it("keeps its id when it is committed here", async () => {
      await onBranch();
      git("update-ref", "-d", "refs/remotes/origin/publish/1");
      expect(await keeps()).toBeUndefined();
      git("symbolic-ref", "HEAD", "refs/heads/publish/1");
      expect(await keeps()).toBe("online");
    });

    it("keeps its id when GitHub can't be reached", async () => {
      await onBranch();
      git("update-ref", "-d", "refs/remotes/origin/publish/1");
      fs.renameSync(github(), `${github()}.away`);
      expect(await keeps()).toBe("online");
    });
  });

  it("doesn't undo a rename while something uses the note's new id", async () => {
    publish();
    inVault(BARN, "Leans to the left.\n");
    await sync();
    rename();
    const { run } = await sync();
    const world = read(WORLD);
    const tie = "quessaly/npcs/odd-fennick.md";
    const text = read(tie);
    const uses: [string, string, string][] = [
      [WORLD, world, world.replace(/note: [\w-]+/, "note: red-barn")],
      [WORLD, world, world.replace(/^notes:\n/m, "notes:\n  red-barn:\n    visibility: dm\n    basedOn: player\n")], // prettier-ignore
      [tie, text, text.replace("entity: saltmeadow", "entity: red-barn")],
    ];
    for (const [file, was, now] of uses) {
      expect(now).not.toBe(was);
      fs.writeFileSync(disk(file), now);
      const before = snapshot();
      const r = await undo(run.id);
      expect(r).toMatchObject({ status: 409, body: { error: "InUse" } });
      expect(snapshot()).toEqual(before);
      fs.writeFileSync(disk(file), was);
    }
    expect(await undo(run.id)).toMatchObject({ status: 200 });
    expect(builds().notes.some((n) => n.note.id === "old-barn")).toBe(true);
  });

  it("keeps the kind of a note that moves to a folder that says none, and says when it changes", async () => {
    inVault("People/Tobin.md", "Mends nets.\n");
    await sync();
    const move = (from: string, to: string) => {
      fs.mkdirSync(path.join(vault, to), { recursive: true });
      fs.renameSync(path.join(vault, from, "Tobin.md"), path.join(vault, to, "Tobin.md"));
    };
    move("People", "Table Stuff");
    let c = await check();
    for (const l of c.lines) expect(l).toMatchObject({ type: "person" });
    await sync();
    expect(builds().notes.find((n) => n.note.id === "tobin")!.note.type).toBe("person");
    move("Table Stuff", "Places");
    expect((await check()).lines).toMatchObject([{ what: "rename", type: "person" }]);
    inVault("Places/Tobin.md", "Mends sails.\n");
    c = await check();
    expect(c.lines).toMatchObject([{ type: "location", wasType: "person" }]);
  });

  it("takes every synced note out of an atlas that is public again, the archived ones too", async () => {
    const own = snapshot();
    const extra = "01_Lore/Oath.md";
    inVault(extra, "An old oath, sworn twice.\n");
    await sync();
    fs.rmSync(path.join(vault, extra));
    await sync();
    expect(fs.existsSync(disk("quessaly/archive/lore/oath.md"))).toBe(true);
    const before = snapshot();
    const map = syncMap();
    setHosting("public");
    const blocked = () => checkVaultContent({ root, config: path.join(root, "atlas.next.config.json") }); // prettier-ignore
    expect(await blocked()).toBe(19);
    // The pins go right after the notes, so a version has what is on the maps until now.
    const world = read(WORLD);
    fs.writeFileSync(disk(WORLD), world.replace(/note: [\w-]+/, "note: pip-sorrel"));
    const r = await post(P.importRemoveVault, {});
    expect(r).toMatchObject({ status: 200, body: { runs: [{ world: "quessaly", count: 3 }] } });
    const [kept] = listVersions(root, readEditorConfig(root));
    const { files } = openVersion(root, readEditorConfig(root), kept.id);
    expect(files.map((f) => f.path)).toContain(PIP_FILE);
    fs.writeFileSync(disk(WORLD), world);
    const now = openVersion(root, readEditorConfig(root), kept.id);
    expect(now.files.find((f) => f.path === WORLD)?.text).toContain("note: pip-sorrel");
    expect(snapshot()).toEqual(own);
    expect(syncMap()).toEqual({});
    expect(await blocked()).toBe(0);
    // Nothing from the vault is written while the atlas is public, by Undo either (R-01).
    expect(await undo(r.body.runs[0].id)).toMatchObject({ status: 403 });
    expect(snapshot()).toEqual(own);
    setHosting("private");
    // Also after a reload, and with other imports since.
    const removed = async () => (await (await fetch(origin + P.import)).json()).removed;
    await commit((await check(PASTE)).lines, PASTE);
    expect(await removed()).toMatchObject([{ id: r.body.runs[0].id, count: 3 }]);
    fs.rmSync(disk("quessaly/lore/a-pasted-one.md"));
    expect(await undo(r.body.runs[0].id)).toMatchObject({ status: 200 });
    expect(await removed()).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(syncMap()).toEqual(map);
  });

  it("takes a note that is gone from the vault to the archive folder, ticked by itself (R-118)", async () => {
    await sync();
    fs.rmSync(path.join(vault, PIP));
    const before = snapshot();
    const c = await check();
    expect(c.lines).toHaveLength(1);
    expect(c.lines[0]).toMatchObject({ what: "gone", id: "pip-sorrel", ticked: true, uses: 0 });
    const r = await sync((l) => l.ticked);
    expect(r.removed).toBe(1);
    expect(fs.existsSync(disk(PIP_FILE))).toBe(false);
    expect(fs.existsSync(disk("quessaly/archive/npcs/pip-sorrel.md"))).toBe(true);
    expect(syncMap()).not.toHaveProperty([PIP]);
    await undo(r.run.id);
    expect(snapshot()).toEqual(before);
    expect(syncMap()).toHaveProperty([PIP]);
  });

  it("only takes the players from a note that was edited in the atlas, gone or moved to a DM folder", async () => {
    inVault("01_Lore/Oath.md", "An old oath.\n");
    await sync();
    const file = (await check()).lines.length === 0 ? "quessaly/lore/oath.md" : "";
    fs.writeFileSync(disk(file), read(file) + "\nMine.\n");
    fs.renameSync(path.join(vault, "01_Lore/Oath.md"), path.join(vault, "03_Entities/Oath.md"));
    expect((await check()).lines).toMatchObject([
      { hold: "vault-more-secret", localEdits: true, hideOnly: "edited", ticked: true },
    ]);
    fs.rmSync(path.join(vault, "03_Entities/Oath.md"));
    expect((await check()).lines).toMatchObject([
      { what: "gone", hideOnly: "edited", ticked: true },
    ]);
    expect(await sync()).toMatchObject({ removed: 0, hidden: 1 });
    expect(read(file)).toMatch(/visibility: dm[^]*Mine\./);
    // Now only the archive is left to choose, and that would take the edits along.
    expect((await check()).lines).toMatchObject([
      { what: "gone", goneWhy: "edited", ticked: false },
    ]);
  });

  it("ticks a note by itself that was only moved to a DM folder", async () => {
    inVault("01_Lore/Oath.md", "An old oath.\n");
    await sync();
    fs.renameSync(path.join(vault, "01_Lore/Oath.md"), path.join(vault, "03_Entities/Oath.md"));
    expect((await check()).lines).toMatchObject([
      { what: "rename", hold: "vault-more-secret", ticked: true },
    ]);
    await sync((l) => l.ticked);
    expect(read("quessaly/lore/oath.md")).toMatch(/visibility: dm/);
    expect((await check()).lines).toEqual([]);
  });

  it("ticks nothing when many notes are gone at once: the vault may still be downloading", async () => {
    const names = [1, 2, 3, 4].map((n) => `01_Lore/Extra ${n}.md`);
    names.forEach((n, i) => inVault(n, `Text number ${i}.\n`));
    await sync();
    names.slice(0, 3).forEach((n) => fs.rmSync(path.join(vault, n)));
    const gone = (await check()).lines.filter((l) => l.what === "gone");
    expect(gone.map((l) => l.ticked)).toEqual([false, false, false]);
  });

  it("doesn't call a note gone when its folder just isn't ticked", async () => {
    await sync();
    const c = await check(target({ vault: { root: vault, folders: ["01_Lore"], ignore: [] } }));
    expect(c).toMatchObject({ lines: [], unchanged: 1 });
  });

  it("holds a note that was edited here since the last sync", async () => {
    await sync();
    fs.writeFileSync(disk(PIP_FILE), read(PIP_FILE).replace("rope", "string"));
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSells twine.\n");
    const l = line(await check(), PIP);
    expect(l).toMatchObject({ hold: "local-edits", canTick: true, ticked: false });
  });

  it("keeps the vault's secrecy when a note was edited here as well", async () => {
    await sync();
    fs.writeFileSync(disk(TIDES_FILE), read(TIDES_FILE).replace("twice", "once"));
    inVault(TIDES, "---\ntitle: The Quiet Tides\natlas:\n  visibility: dm\n---\nA secret.\n");
    const l = line(await check(), TIDES);
    expect(l).toMatchObject({
      hold: "vault-more-secret",
      localEdits: true,
      visibility: "dm",
      was: "player",
    });
    await sync((x) => x.key === TIDES);
    expect(read(TIDES_FILE)).toContain("visibility: dm");
    // Only that: the words from here stay, and the vault's text is asked about after it.
    expect(read(TIDES_FILE)).toContain("once");
    expect(line(await check(), TIDES)).toMatchObject({ hold: "local-edits", ticked: false });
    await sync((x) => x.key === TIDES);
    expect(read(TIDES_FILE)).toContain("A secret.");
    expect(read(TIDES_FILE)).toContain("visibility: dm");
  });

  it("says when a note's own setting in the editor no longer counts", async () => {
    await sync();
    fs.writeFileSync(
      disk(WORLD),
      `${read(WORLD).replace(/^notes:\n/m, "notes:\n  the-quiet-tides:\n    visibility: rumor\n    basedOn: player\n")}`,
    );
    expect(read(WORLD)).toContain("the-quiet-tides");
    inVault(TIDES, "---\ntitle: The Quiet Tides\natlas:\n  visibility: dm\n---\nA secret.\n");
    expect(line(await check(), TIDES).stale).toBe(true);
    const r = await sync((x) => x.key === TIDES);
    expect(r.stale).toEqual([{ id: "the-quiet-tides", title: "The Quiet Tides" }]);
  });

  it("can't bring in a note whose id another world has", async () => {
    inVault(PIP, "---\ntitle: The Tide Warden\n---\nHi\n");
    const l = line(await check(), PIP);
    expect(l).toMatchObject({ hold: "id-in-other-world", otherWorld: "skerrow", canTick: false });
    expect((await commit([l])).status).toBe(409);
  });

  it("holds a note the atlas wrote itself, and two notes with one id", async () => {
    inVault(PIP, "---\ntitle: Gilda Moth\natlas:\n  visibility: player\n---\nFrom the vault.\n");
    expect(line(await check(), PIP)).toMatchObject({ what: "update", hold: "written-here" });
    inVault(PIP, "---\ntitle: Twin\ntags: [npc]\n---\nOne.\n");
    inVault("03_Entities/Twin.md", "---\ntitle: Twin\n---\nTwo.\n");
    const twins = (await check()).lines.filter((l) => l.id === "twin");
    expect(twins.map((l) => [l.hold, l.ticked])).toEqual([
      ["same-id", false],
      ["same-id", false],
    ]);
    expect((await commit(twins)).status).toBe(422);
    expect((await commit(twins.slice(0, 1))).status).toBe(200);
  });

  it("explains a missing vault, a note it can't read, and a list that is out of date", async () => {
    const missing = target({ vault: { root: path.join(tmp, "nope"), folders: [], ignore: [] } });
    const r = await post(P.importCheck, missing);
    expect(r).toMatchObject({ status: 400, body: { error: "Vault" } });
    expect(r.body.detail).toContain("no folder at that path");

    inVault("01_Lore/Broken.md", "---\ntitle: [\n---\nHi\n");
    const c = await check();
    expect(line(c, "01_Lore/Broken.md")).toMatchObject({ hold: "unreadable", canTick: false });

    inVault(PIP, "---\ntitle: Pip Sorrel\n---\nChanged after the check.\n");
    const before = snapshot();
    const late = await commit(c.lines.filter((l) => l.ticked));
    expect(late).toMatchObject({ status: 409, body: { error: "Changed" } });
    expect(snapshot()).toEqual(before);
  });

  it("doesn't read an empty or another vault folder as everything deleted (R-97)", async () => {
    await sync();
    fs.renameSync(vault, `${vault}-moved`);
    fs.mkdirSync(vault);
    expect(await check()).toMatchObject({ otherVault: true, lines: [] });
    inVault("Elsewhere/Other.md", "Something else.\n");
    const other = await check();
    expect(other.otherVault).toBe(true);
    expect(other.lines.map((l) => l.what)).toEqual(["new"]);
    // The same notes, a folder deeper: they were moved, not deleted.
    fs.rmSync(vault, { recursive: true });
    fs.mkdirSync(vault);
    fs.renameSync(`${vault}-moved`, path.join(vault, "Vault"));
    const moved = await check();
    expect(moved.otherVault).toBeUndefined();
    expect(moved.lines.map((l) => l.what)).toEqual(["rename", "rename"]);
  });

  it("says how to go on when the list of synced notes is damaged (R-97)", async () => {
    await sync();
    inVault(PIP, "---\ntitle: Pip Sorrel\n---\nNew words.\n");
    await sync();
    const file = path.join(root, ".local-atlas", "sync-map.json");
    fs.writeFileSync(file, Buffer.alloc(80));
    const r = await post(P.importCheck, target());
    expect(r.status).toBe(409);
    expect(r.body.detail).toContain("sync-map.before.json");
    fs.renameSync(path.join(root, ".local-atlas", "sync-map.before.json"), file);
    expect((await check()).lines).toEqual([]);
  });

  it("writes nothing when the sync map is locked", async () => {
    const lines = (await check()).lines;
    fs.mkdirSync(path.join(root, ".local-atlas"), { recursive: true });
    fs.writeFileSync(path.join(root, ".local-atlas", "sync-map.json.lock"), "other");
    const before = snapshot();
    const r = await commit(lines);
    expect(r).toMatchObject({ status: 409, body: { error: "SyncMap" } });
    expect(snapshot()).toEqual(before);
  });
});

describe("the public repository guard (R-01)", () => {
  it.each([[["atlas.config.json"]], [["atlas.next.config.json"]]])(
    "checks but never syncs while %s says public",
    async (files) => {
      const status = async () => (await (await fetch(origin + P.import)).json()).canSync;
      expect(await status()).toBe(true);
      setHosting("public", files);
      expect(await status()).toBe(false);
      const before = snapshot();
      const c = await check();
      expect(c.lines).toHaveLength(2);
      expect(await commit(c.lines)).toMatchObject({
        status: 403,
        body: { error: "HostingPublic" },
      });
      expect(snapshot()).toEqual(before);
      expect(fs.readdirSync(path.join(root, ".local-atlas"))).toEqual(["vault-memory.json"]);
    },
  );

  it("lets a paste through, but not a paste or a redo of a vault note", async () => {
    const r = await sync();
    await undo(r.run.id);
    setHosting("public");
    const own = { world: "quessaly", drafts: [{ key: "a", filename: "Own.md", text: "Mine.\n" }] };
    expect((await commit((await check(own)).lines, own)).status).toBe(200);
    const marked = {
      world: "quessaly",
      drafts: [{ key: "a", filename: "Copy.md", text: "---\natlas:\n  source: vault\n---\nHi\n" }],
    };
    const before = snapshot();
    expect((await commit((await check(marked)).lines, marked)).status).toBe(403);
    expect((await undo(r.run.id, false)).status).toBe(403);
    expect(snapshot()).toEqual(before);
  });
});

describe("undo", () => {
  it("puts the files and the sync map back, and does it again", async () => {
    const before = snapshot();
    const r = await sync();
    const after = snapshot();
    expect((await undo(r.run.id)).body.run.undone).toBe(true);
    expect(snapshot()).toEqual(before);
    expect(syncMap()).toEqual({});
    await undo(r.run.id, false);
    expect(snapshot()).toEqual(after);
    expect(Object.keys(syncMap())).toHaveLength(2);
  });

  it("is refused when a file changed since, and touches nothing", async () => {
    const r = await sync();
    fs.appendFileSync(disk(PIP_FILE), "Edited here.\n");
    const before = snapshot();
    const u = await undo(r.run.id);
    expect(u).toMatchObject({ status: 409, body: { error: "Changed" } });
    expect(u.body.detail).toContain(PIP_FILE);
    expect(snapshot()).toEqual(before);
  });

  it("is refused while a note it would remove has a pin", async () => {
    const r = await sync();
    fs.writeFileSync(
      disk(WORLD),
      read(WORLD).replace(/^( +)pins:\n/m, "$1pins:\n$1  - { note: pip-sorrel, x: 5, y: 5 }\n"),
    );
    const u = await undo(r.run.id);
    expect(u).toMatchObject({ status: 409, body: { error: "InUse" } });
    expect(u.body.detail).toContain("Pip Sorrel");
  });

  it("a sync that was cut off halfway goes on with the next one, and can be undone (R-97)", async () => {
    const before = snapshot();
    const { run } = await sync();
    // As when the computer stops after the first note.
    fs.rmSync(disk(TIDES_FILE));
    fs.rmSync(path.join(root, ".local-atlas/sync-map.json"));
    const left = await check();
    expect(left.lines.map((l) => [l.key, l.what, l.ticked])).toEqual([[TIDES, "new", true]]);

    expect((await undo(run.id)).status).toBe(200);
    expect(snapshot()).toEqual(before);
    expect((await undo(run.id, false)).status).toBe(200);
    expect(read(TIDES_FILE)).toContain("They come in twice.");
    expect((await check()).lines).toEqual([]);
  });

  it("knows the last import, also after a reload", async () => {
    const r = await sync();
    const last = async () => (await (await fetch(origin + P.import)).json()).last;
    expect(await last()).toEqual(r.run);
    await undo(r.run.id);
    expect(await last()).toBeNull();
    expect((await undo("../../x")).status).toBe(409);
  });
});

describe("Paste notes", () => {
  const paste = (...drafts: object[]) => ({
    world: "quessaly",
    drafts: drafts.map((d, i) => ({ key: `d${i}`, filename: "note.md", text: "Hi\n", ...d })),
  });

  it("arrives as DM only, in the folder of its type, with what the DM chose", async () => {
    const req = paste(
      { title: "Tamsin Reed", type: "npc" },
      { title: "Low Bridge", type: "place", visibility: "player", folder: "lore" },
    );
    const c = await check(req);
    expect(c.lines[0]).toMatchObject({ path: "quessaly/npcs/tamsin-reed.md", visibility: "dm" });
    expect(c.lines[1]).toMatchObject({ path: "quessaly/lore/low-bridge.md", visibility: "player" });
    expect(c.folders).toEqual(expect.arrayContaining(["lore", "npcs", "places"]));
    expect(await commit(c.lines, req)).toMatchObject({
      status: 200,
      body: { created: 2, run: { kind: "paste" } },
    });
    expect(read("quessaly/npcs/tamsin-reed.md")).not.toContain("source: vault");
    expect(syncMap()).toEqual({});
    expect(() => builds()).not.toThrow();
  });

  it("holds a note the atlas has, and refuses another world's id or a folder outside", async () => {
    const c = await check(
      paste(
        { title: "Gilda Moth", text: "---\natlas:\n  visibility: player\n---\nHi\n" },
        { title: "Marra Quillon" },
        { title: "The Tide Warden" },
        { title: "Out", folder: "../../x" },
        { title: "Kept Out", folder: "archive" },
      ),
    );
    expect(c.lines.map((l) => [l.hold, l.canTick])).toEqual([
      ["written-here", true],
      ["vault-more-secret", true],
      ["id-in-other-world", false],
      ["bad-folder", false],
      ["bad-folder", false],
    ]);
  });

  it("says that a [!dm] callout hides nothing, and holds the note when players get it", async () => {
    const text = "Open.\n\n> [!dm] Only for the DM\n> He is the spy.\n";
    const c = await check(
      paste({ title: "Low Bridge", text }, { title: "High Bridge", text, visibility: "player" }),
    );
    expect(c.lines.map((l) => [l.dmMarks, l.hold, l.ticked])).toEqual([
      [["[!dm]"], undefined, true],
      [["[!dm]"], "dm-mark", false],
    ]);
  });
});

it("the check brings the text there is now and the one that would come (R-87)", async () => {
  await sync();
  const file = path.join(vault, TIDES);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8") + "\nThe bell rings twice.\n");
  const { text } = line(await check(), TIDES);
  expect(text!.after).toContain("The bell rings twice.");
  expect(text!.now).not.toContain("The bell rings twice.");
  expect(text!.now).not.toContain("visibility:");
});
