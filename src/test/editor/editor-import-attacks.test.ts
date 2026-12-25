// @vitest-environment node
/**
 * Vault and pasted notes that try to reach players unasked, or to cost the DM
 * a text (review of R-65): an invented vault and a copy of the test world,
 * through the real routes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createDevRouter, DEV_ROUTES } from "../../../scripts/vite-plugin-atlas-save";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { DEV_API_PATHS, DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import type { ImportCheck, ImportLine } from "@/atlas/sync/importLine";
import { linkDir } from "../helpers/links";
import { chooseFolders } from "../helpers/vaultFolders";

let tmp: string;
let root: string;
let vault: string;
let server: http.Server;
let origin: string;

const REPO = process.cwd();
const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");
const inVault = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const png = (color: string) =>
  sharp({ create: { width: 4, height: 4, channels: 3, background: color } })
    .png()
    .toBuffer();

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-attack-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.mkdirSync(root);
  fs.mkdirSync(vault);
  fs.cpSync(path.join(REPO, "content-next"), disk(""), { recursive: true });
  chooseFolders(disk(""));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO, f), "utf8"));
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
  // The live content is still v1, so the new editor works on the test world.
  fs.mkdirSync(path.join(root, "content"));
  fs.writeFileSync(path.join(root, "content", "world.yaml"), "world: {}\n");
  const router = createDevRouter([...DEV_ROUTES, ...EDITOR_V2_ROUTES], root);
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
const target = (ignore: string[] = []) => ({
  world: "quessaly",
  vault: { root: vault, folders: [] as string[], ignore },
});
const paste = (...drafts: object[]) => ({
  world: "quessaly",
  drafts: drafts.map((d, i) => ({ key: `d${i}`, filename: "note.md", text: "Hi\n", ...d })),
});
const check = async (req: unknown = target()): Promise<ImportCheck> => {
  const r = await post(P.importCheck, req);
  expect(r.body).not.toHaveProperty("error");
  return r.body;
};
const commit = (lines: ImportLine[], req: object = target()) =>
  post(P.import, { ...req, picks: lines.map(({ key, stamp }) => ({ key, stamp })) });
const sync = async (pick = (l: ImportLine) => l.ticked, req: object = target()) => {
  const r = await commit((await check(req)).lines.filter(pick), req);
  expect(r).toMatchObject({ status: 200 });
  return r.body;
};
const only = async (req: unknown = target()) => {
  const { lines } = await check(req);
  expect(lines).toHaveLength(1);
  return lines[0];
};

/** One vault note per case, all brought in at once: each is still read, and written, on its own. */
function inVaultAll(cases: readonly (readonly [string, string])[], note: (yaml: string) => string) {
  const at = cases.map(([what, text], i) => {
    inVault(`01_Lore/Low Tide ${i}.md`, note(text).replaceAll("Low Tide", `Low Tide ${i}`));
    return { what, title: `Low Tide ${i}`, file: `quessaly/lore/low-tide-${i}.md` };
  });
  return {
    /** Of each case, what `of` says of its line. */
    async lines<T>(of: (l: ImportLine) => T): Promise<Record<string, T | undefined>> {
      const { lines } = await check();
      expect(lines).toHaveLength(cases.length);
      const line = (title: string) => lines.find((l) => l.title.startsWith(title));
      return Object.fromEntries(at.map((c) => [c.what, line(c.title) && of(line(c.title)!)]));
    },
    /** Of each case, what `of` says of the note it became. */
    notes: <T>(of: (text: string) => T): Record<string, T> =>
      Object.fromEntries(at.map((c) => [c.what, of(read(c.file))])),
    /** The same answer for every case. */
    all: <T>(value: T): Record<string, T> => Object.fromEntries(at.map((c) => [c.what, value])),
  };
}

describe("who sees a vault note", () => {
  const SETTINGS = [
    ["a list", "atlas:\n  visibility: [dm]"],
    ["empty", "atlas:\n  visibility:"],
    ["a number", "atlas:\n  visibility: 1"],
    ["outside the atlas block", "visibility: dm"],
    ["Obsidian's own publish: false", "publish: false"],
    ["no atlas block but a word", "atlas: dm"],
    ["a list beside publish: true", "atlas:\n  visibility: [dm]\n  publish: true"],
    ["a capital letter outside the atlas block", "Visibility: dm"],
    ["a capital letter in atlas", "Atlas:\n  visibility: dm"],
    ["a capital letter in the atlas block", "atlas:\n  Visibility: dm"],
    ["a capital letter beside the real one", "atlas:\n  visibility: player\n  Visibility: dm"],
    ["a capital letter in publish", "atlas:\n  visibility: player\n  Publish: false"],
    ["one flat key", "atlas.visibility: dm"],
    ["Obsidian's own publish with a capital letter", "Publish: false"],
  ] as const;
  const withSetting = (yaml: string) => `---\ntitle: Low Tide\n${yaml}\n---\nHi\n`;

  it("is dm in a player folder when the note's own setting is odd, whichever way", async () => {
    const cases = inVaultAll(SETTINGS, withSetting);
    expect(await cases.lines((l) => `${l.what} ${l.visibility}`)).toEqual(cases.all("new dm"));
    await sync();
    expect(cases.notes((text) => /^ {2}visibility: (.*)$/m.exec(text)?.[1])).toEqual(
      cases.all("dm"),
    );
  });

  const SHOWN = [
    ["nothing", "aliases: [Ebb]"],
    ["publish: true with a capital letter", "Publish: true"],
    ["its own atlas setting", "Visibility: dm\natlas:\n  visibility: player"],
  ] as const;
  it("is still shown in a player folder when the note says nothing, or says so", async () => {
    const cases = inVaultAll(SHOWN, withSetting);
    expect(await cases.lines((l) => [l.visibility, l.ticked])).toEqual(cases.all(["player", true]));
  });

  it("hides a shown note when the vault's setting stops meaning anything", async () => {
    inVault("01_Lore/Low Tide.md", "---\ntitle: Low Tide\n---\nHi\n");
    await sync();
    inVault("01_Lore/Low Tide.md", "---\ntitle: Low Tide\nvisibility: dm\n---\nSecret\n");
    expect(await only()).toMatchObject({ hold: "vault-more-secret", visibility: "dm" });
  });

  it("reads a pasted note's unknown setting as dm", async () => {
    const req = paste({ title: "Low Tide", visibility: "everyone", text: "---\natlas:\n  visibility: player\n---\nHi\n" }); // prettier-ignore
    expect(await only(req)).toMatchObject({ visibility: "dm" });
  });
});

describe("a note the build would refuse", () => {
  const REFUSED = [
    ["an open %% block", "---\ntitle: Low Tide\n---\nHi\n%% the baron did it\n"],
    ["an open :::dm block", "---\ntitle: Low Tide\n---\nHi\n:::dm\nthe baron did it\n"],
    ["a file link", "---\ntitle: Low Tide\n---\n[map](secret.pdf)\n"],
    ["a DM part in its title", "---\ntitle: Low Tide %%the baron did it%%\n---\nHi\n"],
  ] as const;
  it("can't be ticked, and says why", async () => {
    const cases = inVaultAll(REFUSED, (text) => text);
    expect(await cases.lines((l) => [l.canTick, l.ticked, !!l.problem])).toEqual(
      cases.all([false, false, true]),
    );
  });
});

describe("pictures", () => {
  it("keeps a picture out when it is in a place the DM told Sync to skip", async () => {
    inVault("03_Entities/Hidden/face.png", await png("#a33"));
    inVault("03_Entities/Pip.md", "---\ntitle: Pip\n---\n![[face.png]]\n");
    const r = await sync(undefined, target(["03_Entities/Hidden/**"]));
    expect(r.skippedImages).toBe(1);
    expect(read("quessaly/lore/pip.md")).not.toContain("![[");
  });

  it("drops a missing picture written as one name, not a list", async () => {
    inVault("03_Entities/Pip.md", "---\ntitle: Pip\natlas:\n  images: nowhere.png\n---\nHi\n");
    expect((await sync()).skippedImages).toBe(1);
    expect(read("quessaly/lore/pip.md")).not.toContain("nowhere");
  });

  it("keeps a picture written the old way, in the folders the migration makes", async () => {
    fs.mkdirSync(disk("quessaly/_atlas/images/portraits"));
    fs.writeFileSync(disk("quessaly/_atlas/images/portraits/pip.png"), await png("#a33"));
    inVault("03_Entities/Pip.md", "---\ntitle: Pip\natlas:\n  images: [atlas/assets/portraits/pip.png, atlas/assets/maps/the-lantern-arch.png]\n---\nHi\n"); // prettier-ignore
    expect((await sync()).skippedImages).toBe(0);
    expect(read("quessaly/lore/pip.md")).toContain("portraits/pip.png");
  });

  it("leaves nothing odd behind for an embed named like an object's own key", async () => {
    inVault("03_Entities/Pip.md", "---\ntitle: Pip\n---\nHi ![[constructor]]\n");
    await sync();
    expect(read("quessaly/lore/pip.md")).not.toContain("native code");
  });
});

describe("nothing the DM wrote is lost", () => {
  it("holds a note renamed and edited in the vault that was edited here too", async () => {
    inVault("03_Entities/Pip.md", "---\ntitle: Pip Sorrel\n---\nSells rope.\n");
    await sync();
    const file = "quessaly/lore/pip-sorrel.md";
    fs.appendFileSync(disk(file), "Written here.\n");
    fs.rmSync(path.join(vault, "03_Entities/Pip.md"));
    inVault("03_Entities/Pip S.md", "---\ntitle: Pip Sorrel\n---\nSells twine.\n");
    expect(await only()).toMatchObject({ what: "rename", hold: "local-edits", ticked: false });
  });

  it("brings in a new note with the same text as another", async () => {
    inVault("03_Entities/Old Barn.md", "To write.\n");
    await sync();
    inVault("03_Entities/Red Barn.md", "To write.\n");
    expect(await only()).toMatchObject({ what: "new", id: "red-barn", ticked: true });
  });

  it("follows the right one of two notes with the same text", async () => {
    inVault("03_Entities/Old Barn.md", "To write.\n");
    inVault("03_Entities/Red Barn.md", "To write.\n");
    await sync();
    fs.renameSync(path.join(vault, "03_Entities/Red Barn.md"), path.join(vault, "03_Entities/Tar Barn.md")); // prettier-ignore
    expect(await only()).toMatchObject({ what: "rename", id: "red-barn", title: "Tar Barn" });
  });

  it("keeps two notes with the same text apart when their folder and one name change together", async () => {
    inVault("03_Entities/Bar.md", "To write.\n");
    inVault("03_Entities/Foo.md", "To write.\n");
    await sync();
    fs.rmSync(path.join(vault, "03_Entities"), { recursive: true });
    inVault("03_Entities/people/Aaa.md", "To write.\n");
    inVault("03_Entities/people/Bar.md", "To write.\n");
    const { lines } = await check();
    expect(Object.fromEntries(lines.map((l) => [l.title, [l.id, l.ticked]]))).toEqual({
      Aaa: ["foo", true],
      Bar: ["bar", true],
    });
  });

  it.each([
    ["two notes were renamed", ["Aaa", "Bbb"]],
    ["one was renamed and one deleted", ["Aaa"]],
  ])("asks which of the notes with one text it was when %s", async (_what, now) => {
    inVault("03_Entities/Bar.md", "To write.\n");
    inVault("03_Entities/Foo.md", "To write.\n");
    await sync();
    fs.rmSync(path.join(vault, "03_Entities"), { recursive: true });
    for (const n of now) inVault(`03_Entities/${n}.md`, "To write.\n");
    const renamed = (await check()).lines.filter((l) => l.what === "rename");
    expect(renamed.map((l) => [l.title, l.hold, l.ticked, l.canTick])).toEqual(
      now.map((n) => [n, "rename-link", false, true]),
    );
  });

  it("won't replace an atlas note that isn't UTF-8, since undo couldn't bring it back", async () => {
    const file = disk("quessaly/npcs/gilda-moth.md");
    const old = Buffer.concat([fs.readFileSync(file), Buffer.from([0xe9, 0x0a])]);
    fs.writeFileSync(file, old);
    const req = paste({ title: "Gilda Moth" });
    const { lines } = await check(req);
    expect((await commit(lines, req)).status).toBe(422);
    expect(fs.readFileSync(file).equals(old)).toBe(true);
  });

  it("won't make a world whose folder differs from another's only in letter case", async () => {
    const text = read("quessaly/_atlas/world.yaml");
    const atlas = read("_atlas/atlas.yaml");
    const { files } = await (await fetch(origin + P.source)).json();
    const r = await post(P.write, {
      files: [
        { path: "Quessaly/_atlas/world.yaml", baseHash: null, text: "schemaVersion: 2\nworld: { id: Quessaly, name: Q }\nmaps: []\n" },
        { path: "_atlas/atlas.yaml", baseHash: files.find((f: { path: string }) => f.path === "_atlas/atlas.yaml").hash, text: atlas.replace("  - skerrow", "  - skerrow\n  - Quessaly") },
      ],
    }); // prettier-ignore
    expect(r.status).not.toBe(200);
    expect(read("quessaly/_atlas/world.yaml")).toBe(text);
  });
});

describe("a write that fails half way", () => {
  // Another program has the second file open, or it is read-only: it can't be replaced.
  const stuck = "quessaly/npcs/marra-quillon.md";
  const snapshot = () =>
    fs
      .readdirSync(disk(""), { recursive: true, encoding: "utf8" })
      .sort()
      .map((f) => {
        const abs = disk(f);
        return [f, fs.statSync(abs).isFile() ? fs.readFileSync(abs, "utf8") : ""];
      });
  let held: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    const isStuck = (f: unknown) => String(f) === disk(stuck).split("/").join(path.sep);
    const no = () => {
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    };
    const { renameSync, writeFileSync } = fs;
    held = vi.spyOn(fs, "renameSync").mockImplementation((a, b) => (isStuck(b) ? no() : renameSync(a, b))); // prettier-ignore
    vi.spyOn(fs, "writeFileSync").mockImplementation((f, ...rest) => (isStuck(f) ? no() : writeFileSync(f, ...rest))); // prettier-ignore
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts every other note of an import back", async () => {
    const req = paste({ title: "Gilda Moth" }, { title: "New One" }, { title: "Marra Quillon" });
    const { lines } = await check(req);
    const before = snapshot();
    expect((await commit(lines, req)).status).toBe(500);
    expect(held).toHaveBeenCalled();
    expect(snapshot()).toEqual(before);
  });

  it("puts every other file of a save back", async () => {
    const save = async (rel: string) => {
      const r = await fetch(`${origin}${P.note}?path=${rel}`);
      const { text, hash } = await r.json();
      return { path: rel, text: `${text}More.\n`, baseHash: hash };
    };
    const files = [await save("quessaly/npcs/gilda-moth.md"), await save(stuck)];
    const before = snapshot();
    expect((await post(P.write, { files })).status).toBe(500);
    expect(snapshot()).toEqual(before);
  });
});

describe("names", () => {
  it("doesn't store a map image under a name git on Windows can't add", async () => {
    const r = await fetch(`${origin}${P.image}?world=quessaly&name=Aux.png`, {
      method: "POST",
      headers: { Origin: origin },
      body: new Uint8Array(await png("#a33")),
    });
    expect((await r.json()).src).toBe("images/aux-map.png");
  });

  it("gives notes called Con, Aux and nul files Windows and git take", async () => {
    const names = ["Con", "Aux", "nul"];
    const req = paste(...names.map((title) => ({ title, text: `${title}\n` })));
    const { lines } = await check(req);
    expect(lines.map((l) => l.title)).toEqual(names);
    for (const l of lines) expect(l.path).not.toMatch(/\/(con|aux|nul)\.md$/);
    expect((await commit(lines, req)).status).toBe(200);
    const { notes } = await (await fetch(origin + P.notes)).json();
    for (const t of names) {
      const made = notes.find((n: { title: string }) => n.title === t);
      const r = await fetch(`${origin}${P.note}?path=${encodeURIComponent(made.path)}`);
      expect(r.status, t).toBe(200);
    }
  });
});

describe("other sites and links", () => {
  it("gives another site's page nothing, also when the browser sends no Origin", async () => {
    // An <img> or a no-cors fetch: only Sec-Fetch-Site says where it comes from.
    const ask = (site: string) =>
      new Promise<number>((resolve, reject) => {
        const url = `${origin}${DEV_API_PATHS.vaultFolders}?vaultRoot=${encodeURIComponent(vault)}`;
        http
          .get(url, { headers: { "Sec-Fetch-Site": site } }, (r) => {
            r.resume();
            resolve(r.statusCode!);
          })
          .on("error", reject);
      });
    expect(await ask("cross-site")).toBe(403);
    expect(await ask("same-origin")).toBe(200);
    expect(await ask("none")).toBe(200);
  });

  it("reads a vault with a folder linked into itself once", async () => {
    inVault("03_Entities/People/Pip.md", "x".repeat(400_000));
    linkDir(path.join(vault, "03_Entities"), path.join(vault, "03_Entities/People/loop"));
    const r = await post(P.importCheck, target());
    expect(r.status).toBe(200);
    expect(r.body.lines).toHaveLength(1);
  });

  it("reads and writes nothing through a linked folder", async () => {
    const away = path.join(tmp, "away");
    fs.mkdirSync(away);
    fs.writeFileSync(path.join(away, "x.png"), await png("#000"));
    fs.writeFileSync(path.join(away, "x.md"), "secret");
    fs.rmSync(disk("skerrow/_atlas/images"), { recursive: true });
    linkDir(away, disk("skerrow/_atlas/images"));
    linkDir(away, disk("quessaly/things"));
    const get = async (p: string) => (await fetch(origin + p)).status;
    expect(await get(`${P.image}?path=skerrow/_atlas/images/x.png`)).toBe(403);
    expect(await get(`${P.images}?world=skerrow`)).toBe(403);
    expect(await get(`${P.files}?world=skerrow`)).toBe(403);
    expect(await get(`${P.note}?path=quessaly/things/x.md`)).toBe(403);
    const w = { path: "quessaly/things/y.md", text: "---\ntitle: Y\n---\n", baseHash: null };
    expect((await post(P.write, { files: [w] })).status).toBe(403);
    expect(fs.readdirSync(away).sort()).toEqual(["x.md", "x.png"]);
  });
});
