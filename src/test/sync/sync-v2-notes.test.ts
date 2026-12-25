// @vitest-environment node
/**
 * What Sync knows and says about v2 notes (R-73): the type their folder gives
 * them, notes the build would refuse, links players can't follow, redrawn
 * pictures, and notes another computer synced. An invented vault is synced into
 * a copy of the test world, which is then built for players.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { runBuild } from "../../../scripts/build-atlas";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { publishWarnings } from "../../../scripts/atlas/editor-publish/warnings";
import { importCheckRoute } from "../../../scripts/atlas/editor-routes/import";
import { planImport, planWrites } from "../../../scripts/atlas/editor-routes/importPlan";
import { applyImport, undoImport } from "../../../scripts/atlas/editor-routes/importRuns";
import type { ImportLine, ImportRequest } from "@/atlas/sync/importLine";
import { lineReasons } from "@/editor/panels/importWords";
import { chooseFolders } from "../helpers/vaultFolders";

const REPO = path.resolve(__dirname, "../../..");
const PIP = "03_Entities/NPCs/Pip Sorrel.md";
const PIP_FILE = "quessaly/npcs/pip-sorrel.md";
const TIDES = "01_Lore/The Quiet Tides.md";
const TIDES_FILE = "quessaly/lore/the-quiet-tides.md";
const QUAY = "02_Regions/Settlements/Low Quay.md";

let tmp: string;
let root: string;
let vault: string;
const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");
const inVault = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const request = (over: Partial<ImportRequest> = {}): ImportRequest => ({
  world: "quessaly",
  vault: { root: vault, folders: [], ignore: [] },
  ...over,
});
const check = async (req = request()) => (await planImport(root, req)).check;
const line = async (key: string, req = request()) =>
  (await check(req)).lines.find((l) => l.key === key)!;
async function sync(pick: (l: ImportLine) => boolean = (l) => l.ticked, req = request()) {
  const writes = await planWrites(root, req, (await check(req)).lines.filter(pick));
  return applyImport(root, writes, { world: "quessaly", kind: "sync" });
}
/** Another computer: the same repository, without this one's own files. */
const otherComputer = () =>
  fs.rmSync(path.join(root, ".local-atlas"), { recursive: true, force: true });
const build = () => runBuild({ player: true, strict: true }, root);
/** Every text file players get, from every campaign. */
const shipped = () => {
  const dir = path.join(root, ".atlas-campaigns");
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /[\\/]atlas[\\/].*\.json$/.test(f))
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
};
const picture = (background: string) =>
  sharp({ create: { width: 4, height: 4, channels: 3, background } })
    .png()
    .toBuffer();

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-v2-notes-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.cpSync(path.join(REPO, "content-next"), disk(""), { recursive: true });
  chooseFolders(disk(""));
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
  // Every folder that was chosen for is there: one that is gone makes Sync careful (R-118).
  fs.mkdirSync(path.join(vault, "04_Factions"), { recursive: true });
  inVault(PIP, "Sells rope by the ell.\n");
  inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nThey come in twice.\n");
  inVault(QUAY, "---\ntitle: Low Quay\n---\nSmells of tar.\n");
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("the type of a note that doesn't say it", () => {
  it("is its vault folder's, with the same title and id", async () => {
    inVault("04_Factions/Eel Guild.md", "They count eels.\n");
    inVault("03_Entities/constructor/Odd.md", "Hm.\n");
    expect(await line(PIP)).toMatchObject({
      type: "npc",
      id: "pip-sorrel",
      title: "Pip Sorrel",
      path: PIP_FILE,
    });
    expect(await line(QUAY)).toMatchObject({ type: "settlement", id: "low-quay" });
    expect(await line("04_Factions/Eel Guild.md")).toMatchObject({ type: "faction" });
    const lore = await line(TIDES);
    expect(lore.type).toBe("lore");
    expect(lore).not.toHaveProperty("typeGuessed", true);
    const odd = await line("03_Entities/constructor/Odd.md");
    expect(odd).toMatchObject({ type: "lore", typeGuessed: true });
    expect(lineReasons(odd, "sync").join()).toContain("so it comes in as Lore");
  });

  it("stays what the DM chose when the vault note changes later", async () => {
    await sync(undefined, request({ choices: { [PIP]: { type: "faction" } } }));
    inVault(PIP, "Sells twine now.\n");
    expect(await line(PIP)).toMatchObject({ ticked: true });
    await sync();
    const file = "quessaly/factions/pip-sorrel.md";
    expect(read(file)).toContain("twine");
    expect(read(file)).toMatch(/^ {2}type: faction$/m);
    // A type changed in both places is for the DM to look at.
    inVault(PIP, "---\natlas:\n  type: shop\n---\nSells twine now.\n");
    expect(await line(PIP)).toMatchObject({ hold: "type-conflict", ticked: false });
  });
});

describe("who sees it, chosen by the DM", () => {
  const choose = (visibility: string) =>
    sync(undefined, request({ choices: { [PIP]: { visibility } } }));

  it("stays when the vault says the same as before, also on another computer", async () => {
    await choose("player");
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });
    otherComputer();
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });
    inVault(PIP, "Sells twine now.\n");
    expect(await line(PIP)).toMatchObject({ ticked: true, visibility: "player", was: "player" });
    await sync();
    expect(read(PIP_FILE)).toContain("twine");
    expect(read(PIP_FILE)).toMatch(/^ {2}visibility: player$/m);
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });
  });

  it("is held when the vault itself now keeps the note from players", async () => {
    await choose("player");
    inVault(PIP, "---\natlas: { visibility: dm }\n---\nSells secrets.\n");
    const held = { hold: "vault-more-secret", visibility: "dm", ticked: false };
    expect(await line(PIP)).toMatchObject(held);
    otherComputer();
    expect(await line(PIP)).toMatchObject(held);
  });

  it("is held when nothing remembers what the vault said", async () => {
    await choose("player");
    otherComputer();
    fs.writeFileSync(disk(PIP_FILE), read(PIP_FILE).replace(/^ +asks: .*\n/m, ""));
    expect(await line(PIP)).toMatchObject({ hold: "vault-more-secret", ticked: false });
  });

  it("stays DM only when the vault's text changes and its tag doesn't", async () => {
    const tagged = "---\natlas: { visibility: player }\n---\n";
    inVault(PIP, `${tagged}Sells rope.\n`);
    await choose("dm");
    inVault(PIP, `${tagged}Sells twine.\n`);
    expect(await line(PIP)).toMatchObject({ ticked: true, visibility: "dm" });
    await sync();
    expect(read(PIP_FILE)).toContain("twine");
    expect(read(PIP_FILE)).toMatch(/^ {2}visibility: dm$/m);
  });
});

describe("a note the build would refuse", () => {
  const BAD = {
    "01_Lore/Open End.md": "Known.\n\n%%\nNot known.\n",
    "03_Entities/Hidden End.md": "x\n\n%%\ny\n",
    "01_Lore/Local Picture.md": "Look: ![map](drawings/map.png)\n",
    "01_Lore/Tied.md":
      "---\natlas:\n  relationships:\n    - { entity: pip-sorrel, type: owes, visibility: player }\n---\nx\n",
  };

  it("says why, can't be ticked, and is refused all the same", async () => {
    for (const [rel, text] of Object.entries(BAD)) inVault(rel, text);
    for (const rel of Object.keys(BAD)) {
      const l = await line(rel);
      expect(l, rel).toMatchObject({ hold: "wont-build", canTick: false, ticked: false });
      expect(lineReasons(l, "sync")[0]).toMatch(/can't be published\. .+ Change it in Obsidian/);
      await expect(sync((x) => x.key === rel)).rejects.toMatchObject({ code: "Changed" });
    }
    await sync();
    await expect(build()).resolves.toBeDefined();
  });

  it("is held as a change too, and the atlas keeps the good text", async () => {
    await sync();
    inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nTwice.\n%%\nOr thrice.\n");
    expect(await line(TIDES)).toMatchObject({ what: "update", hold: "wont-build" });
    inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nTwice.\n%%\nOr thrice.\n%%\n");
    expect(await line(TIDES)).toMatchObject({ ticked: true });
  });
});

describe("a link players can't follow", () => {
  it("is named before the sync, however it is written, and never ships", async () => {
    inVault("10_DMNotesAndSecrets/The Drowned Bargain.md", "All of it.\n");
    inVault(
      TIDES,
      "Ask [[Pip Sorrel|the rope man]] of [[The Drowned Bargain]] at [[Low Quay]] or [[Nowhere Yet]].\n%%\n[[Pip Sorrel]]\n%%\n",
    );
    const l = await line(TIDES);
    expect(l).toMatchObject({
      ticked: true,
      hiddenLinks: ["Pip Sorrel", "The Drowned Bargain"],
    });
    expect(lineReasons(l, "sync").join()).toContain(
      '"Pip Sorrel", "The Drowned Bargain", which players don\'t get',
    );
    await sync();
    await build();
    expect(shipped()).toContain("The Quiet Tides");
    expect(shipped()).not.toMatch(/Pip Sorrel|rope man|Drowned Bargain/);
  });

  it("isn't mentioned on a note players don't get", async () => {
    inVault("03_Entities/NPCs/Bel.md", "Knows [[Pip Sorrel]].\n");
    expect((await line("03_Entities/NPCs/Bel.md")).hiddenLinks).toBeUndefined();
  });
});

describe("a picture redrawn in the vault under the same name", () => {
  const ART = "03_Entities/NPCs/pip.png";
  beforeEach(async () => {
    inVault(ART, await picture("#a33"));
    inVault(PIP, "![[pip.png|200]]\n");
    await sync();
    expect((await check()).lines).toEqual([]);
  });

  it("lists the note, brings the picture in, and is then done", async () => {
    inVault(ART, await picture("#3a3"));
    const l = await line(PIP);
    expect(l).toMatchObject({ what: "update", pictureChanged: true, ticked: true });
    expect(lineReasons(l, "sync")).toContain("A picture in it is new or changed.");
    await sync();
    const name = /!\[\[(.+?)\]\]/.exec(read(PIP_FILE))![1];
    const px = await sharp(fs.readFileSync(disk(`quessaly/_atlas/images/${name}`)))
      .raw()
      .toBuffer();
    expect(px[1]).toBeGreaterThan(px[0]);
    expect((await check()).lines).toEqual([]);
  });

  it("is noticed on another computer and after a rename, and isn't when it is just gone", async () => {
    otherComputer();
    expect((await check()).lines).toEqual([]);
    inVault(ART, await picture("#33a"));
    fs.renameSync(path.join(vault, PIP), path.join(vault, "03_Entities/NPCs/Pip.md"));
    expect((await check()).lines).toMatchObject([
      { what: "rename", renamedFrom: PIP, pictureChanged: true, ticked: true },
    ]);
    await sync();
    fs.rmSync(path.join(vault, ART));
    expect((await check()).lines).toEqual([]);
  });

  it("isn't taken from a folder the DM skips", async () => {
    inVault("03_Entities/Old ideas/traitor.png", await picture("#111"));
    inVault(PIP, "![[traitor.png]]\n");
    const req = request({ vault: { root: vault, folders: [], ignore: ["Old ideas"] } });
    const writes = await planWrites(root, req, (await check(req)).lines);
    expect(writes.images.size).toBe(0);
    expect(writes.skippedImages).toBe(1);
  });
});

describe("another computer", () => {
  it("knows what was synced: unchanged, renamed, gone and edited here", async () => {
    await sync();
    otherComputer();
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });

    fs.renameSync(path.join(vault, PIP), path.join(vault, "03_Entities/NPCs/Pip.md"));
    fs.rmSync(path.join(vault, QUAY));
    fs.writeFileSync(disk(TIDES_FILE), read(TIDES_FILE).replace("twice", "once"));
    inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nThrice.\n");
    const { lines } = await check();
    expect(lines).toHaveLength(3);
    expect(lines).toMatchObject([
      { key: TIDES, hold: "local-edits", ticked: false },
      { what: "rename", renamedFrom: PIP, id: "pip-sorrel" },
      { key: `gone:${QUAY}`, what: "gone", ticked: false, goneWhy: "other-computer" },
    ]);
  });

  it("trusts the notes over an old memory of its own", async () => {
    await sync();
    const map = path.join(root, ".local-atlas", "sync-map.json");
    const old = fs.readFileSync(map);
    inVault(PIP, "Sells twine now.\n");
    await sync();
    fs.writeFileSync(map, old);
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });
  });

  it("doesn't call a note edited because of its line ends", async () => {
    await sync();
    otherComputer();
    fs.writeFileSync(disk(PIP_FILE), read(PIP_FILE).replace(/\n/g, "\r\n"));
    inVault(PIP, "Sells twine now.\n");
    expect(await line(PIP)).toMatchObject({ ticked: true });
  });

  it("can sync and undo", async () => {
    await sync();
    otherComputer();
    inVault(PIP, "Sells twine now.\n");
    const before = read(PIP_FILE);
    const run = await sync();
    expect(read(PIP_FILE)).toContain("twine");
    await undoImport(root, run.id, true);
    expect(read(PIP_FILE)).toBe(before);
    expect(await line(PIP)).toMatchObject({ what: "update", ticked: true });
  });

  it("isn't misled by a pasted copy of a synced note", async () => {
    await sync();
    const text = read(PIP_FILE).replace(/^( {2})id: .*$/m, "$1id: pip-two");
    const req: ImportRequest = {
      world: "quessaly",
      drafts: [{ key: "a", filename: "Pip two.md", text, title: "Pip Two" }],
    };
    const writes = await planWrites(root, req, (await check(req)).lines);
    await applyImport(root, writes, { world: "quessaly", kind: "paste" });
    expect(read("quessaly/npcs/pip-two.md")).not.toContain("sha256:");
    otherComputer();
    expect(await check()).toMatchObject({ lines: [], unchanged: 3 });
  });

  it("learns the vault's DM-only names from a check, and Publish says so until then", async () => {
    inVault("10_DMNotesAndSecrets/The Drowned Bargain.md", "All of it.\n");
    inVault(TIDES, "They keep [[The Drowned Bargain]].\n");
    await sync();
    otherComputer();
    const warned = () => publishWarnings(readContent(root)).map((w) => w.message);
    expect(warned().join()).toContain("hasn't read your vault for Quessaly");
    const json = (await importCheckRoute.handle({
      root,
      body: request(),
    } as unknown as Parameters<typeof importCheckRoute.handle>[0])) as { status: number };
    expect(json.status).toBe(200);
    expect(warned().join()).not.toContain("hasn't read your vault");
    await build();
    expect(shipped()).toContain("They keep");
    expect(shipped()).not.toContain("Drowned Bargain");
  });

  it("learns nothing from an empty or wrong folder, and Publish still says so", async () => {
    inVault("10_DMNotesAndSecrets/The Drowned Bargain.md", "All of it.\n");
    await sync();
    const list = path.join(root, ".local-atlas/vault-names.json");
    const wrong = path.join(tmp, "empty");
    fs.mkdirSync(wrong);
    const checkWrong = async () => {
      const body = request({ vault: { root: wrong, folders: [], ignore: [] } });
      const reply = await importCheckRoute.handle({ root, body } as unknown as Parameters<
        typeof importCheckRoute.handle
      >[0]);
      expect(reply).toMatchObject({ status: 200 });
    };
    // A list that is there keeps its names.
    await checkWrong();
    expect(fs.readFileSync(list, "utf8")).toContain("The Drowned Bargain");
    otherComputer();
    await checkWrong();
    fs.writeFileSync(path.join(wrong, "Shopping.md"), "Eggs.\n");
    await checkWrong();
    expect(fs.existsSync(list)).toBe(false);
    const warned = publishWarnings(readContent(root)).map((w) => w.message);
    expect(warned.join()).toContain("hasn't read your vault for Quessaly");
  });

  it("never gets what a note remembers into what players get", async () => {
    await sync();
    expect(read(TIDES_FILE)).toContain(`path: ${TIDES}`);
    await build();
    expect(shipped()).toContain("They come in twice");
    expect(shipped()).not.toMatch(/sha256:|01_Lore|02_Regions/);
  });
});
