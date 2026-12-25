// @vitest-environment node
/**
 * The first Sync of a real vault, rehearsed (R-106): an invented, messy vault of
 * about 150 notes goes into a new world through the editor's own routes, is
 * built for players and scanned, then changes and is synced again. The tests
 * follow each other: each goes on where the one before it stopped.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuild } from "../../../scripts/build-atlas";
import { importCheckRoute, importRoute } from "../../../scripts/atlas/editor-routes/import";
import { campaignArtifacts, scanTasks } from "../../../scripts/atlas/scanRegistry";
import type { ImportCheck, ImportLine, ImportResult } from "@/atlas/sync/importLine";
import { lineReasons } from "@/editor/panels/importWords";
import { captured } from "../helpers/inProcess";
import { DM_NAMES, FOLDERS, put, writeMessyVault } from "../helpers/messyVault";

let tmp: string;
let root: string;
let vault: string;
let first: ImportCheck;
let synced: ImportResult;

const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");
const inVault = (rel: string) => path.join(vault, ...rel.split("/"));
const WORLD = "farholm/_atlas/world.yaml";

async function call<T>(route: typeof importRoute, extra: object = {}): Promise<T> {
  const body = { world: "farholm", vault: { root: vault, folders: FOLDERS, ignore: [] }, ...extra };
  const reply = (await route.handle({ root, body } as unknown as Parameters<
    typeof route.handle
  >[0])) as { status: number; json: T };
  expect(reply).toMatchObject({ status: 200 });
  return reply.json;
}
const check = () => call<ImportCheck>(importCheckRoute);
const sync = (lines: readonly ImportLine[]) =>
  call<ImportResult>(importRoute, { picks: lines.map(({ key, stamp }) => ({ key, stamp })) });
const lineOf = (c: ImportCheck, key: string) => c.lines.find((l) => l.key === key)!;
const words = (l: ImportLine) => lineReasons(l, "sync").join(" ");

/** Builds for players, runs every scan of the stores, and gives all the text players get. */
async function publish(): Promise<string> {
  const { result, err } = await captured(() => runBuild({ player: true, strict: true }, root));
  expect(result, err.join("\n")).toMatchObject({ ok: true });
  const ctx = {
    root,
    configPath: path.join(root, "atlas.next.config.json"),
    contentDir: disk(""),
  };
  const stores = campaignArtifacts(ctx).filter((a) => a.layout === "store" && a.mustNotShip);
  for (const t of scanTasks(ctx, stores)) {
    const scan = await captured(() => t.run());
    expect(scan.result, `${t.label}\n${scan.err.join("\n")}`).toBe(0);
  }
  const dir = path.join(root, ".atlas-campaigns");
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /[\\/]atlas[\\/].*\.json$/.test(f))
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
}

function expectNoSecrets(shipped: string) {
  expect([...new Set(shipped.match(/VEIL[\w-]*/g) ?? [])]).toEqual([]);
  for (const name of DM_NAMES) expect(shipped.normalize("NFC")).not.toContain(name);
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "first-sync-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.cpSync("content-next", disk(""), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
  // A new world with one map and no notes.
  fs.mkdirSync(disk("farholm/_atlas/images"), { recursive: true });
  fs.copyFileSync(
    disk("skerrow/_atlas/images/hookhaven.png"),
    disk("farholm/_atlas/images/farholm.png"),
  );
  fs.writeFileSync(
    disk(WORLD),
    `schemaVersion: 2
world: { id: farholm, name: Farholm }
vaultFolders: { 01_Lore: players, 02_Regions: players, 03_Entities: dm, 04_Factions: dm }
maps:
  - id: farholm-coast
    name: Farholm Coast
    width: 300
    height: 300
    visibility: player
    layers:
      - { id: base, src: images/farholm.png, x: 0, y: 0, width: 300, height: 300 }
    scale: { unitsPerPixel: 1, unitLabel: mi }
    zoom: { min: -1, max: 4 }
`,
  );
  const atlas = read("_atlas/atlas.yaml").replace("  - skerrow\n", "  - skerrow\n  - farholm\n");
  fs.writeFileSync(
    disk("_atlas/atlas.yaml"),
    `${atlas}  - { map: farholm-coast, x: 1200, y: 1400, scale: 1, rotation: 0 }\n`,
  );
  fs.appendFileSync(disk("_atlas/campaigns/main.yaml"), "  farholm-coast:\n    state: open\n");
  await writeMessyVault(vault);
  first = await check();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the first Check", () => {
  it("names every note in the four folders, and none outside them", () => {
    const notes = fs
      .readdirSync(vault, { recursive: true, encoding: "utf8" })
      .map((f) => f.split(path.sep).join("/"))
      .filter((f) => /\.md$/i.test(f) && FOLDERS.includes(f.split("/")[0]))
      .filter((f) => !f.includes("/_drafts/"));
    const named = [...first.lines.map((l) => l.key), ...(first.unread ?? [])];
    expect(named.sort()).toEqual(notes.sort());
    expect(notes.length).toBeGreaterThan(130);
    // Over the size limit: left out, but never without a word.
    expect(first.unread).toEqual(["01_Lore/Too Long Book.md"]);
  });

  it("says of each note it can't bring in what to change", () => {
    for (const l of first.lines.filter((l) => !l.canTick)) expect(words(l)).toMatch(/\w{3}.*\./);
    const say = (key: string) => words(lineOf(first, key));
    expect(say("01_Lore/Colon Title.md")).toMatch(/^Line 2: .*"double quotes"/);
    expect(say("01_Lore/Never Closed Properties.md")).toContain("a line with --- before and after");
    expect(say("01_Lore/Secret In Text.md")).toContain('Its text says "visibility: dm"');
    expect(say("01_Lore/Secret In Text.md")).not.toContain("double quotes");
    expect(say("01_Lore/Open Block.md")).toMatch(
      /A %% isn't closed \(line 3 of the text\)\. Add a second %%/,
    );
    expect(say("02_Regions/Inland/Город.md")).toContain("a letter from A to Z or a number");
  });

  it("tells two notes with one name apart", () => {
    for (const key of ["02_Regions/Coast/The Old Mill.md", "02_Regions/Inland/The Old Mill.md"]) {
      expect(lineOf(first, key)).toMatchObject({ hold: "same-id", ticked: false });
      expect(words(lineOf(first, key))).toContain(`This one is ${key}.`);
      expect(words(lineOf(first, key))).toContain("give one another name in Obsidian");
    }
  });

  it("doesn't tick a note for players with a mark that hides nothing", () => {
    for (const [key, mark] of [
      ["01_Lore/Hashtag Block.md", "#dm-only"],
      ["01_Lore/Secret By Hashtag.md", "dm-only"],
      ["01_Lore/Dm Callout.md", "[!dm]"],
    ]) {
      expect(lineOf(first, key)).toMatchObject({ hold: "dm-mark", canTick: true, ticked: false });
      expect(words(lineOf(first, key))).toContain(`It says "${mark}"`);
    }
  });
});

describe("the first Sync", () => {
  it("writes what is ticked, and the second Check has only the held notes left", async () => {
    const ticked = first.lines.filter((l) => l.ticked);
    synced = await sync(ticked);
    expect(synced.created).toBe(ticked.length);
    const left = await check();
    expect(left.unchanged).toBe(ticked.length);
    expect(left.lines.map((l) => l.key).sort()).toEqual(
      first.lines.flatMap((l) => (l.ticked ? [] : [l.key])).sort(),
    );
    expect(left.lines.filter((l) => l.ticked)).toEqual([]);
  });

  it("names the pictures it left out, and keeps a note embedded in another as a link", () => {
    expect(synced.leftOut).toEqual([
      { note: "Low Quay", picture: "missing.png", why: "missing" },
      { note: "Low Quay", picture: "huge.png", why: "too-large" },
      { note: "Low Quay", picture: "secret-map.png", why: "folder" },
      { note: "Low Quay", picture: "sheet.pdf", why: "kind" },
      { note: "Low Quay", picture: "VEIL-throne.heic", why: "kind" },
      { note: "Low Quay", picture: "VEIL-plan.excalidraw", why: "kind" },
      { note: "Low Quay", picture: "VEIL-plan.excalidraw.md", why: "kind" },
    ]);
    expect(read("farholm/lore/rumours-of-the-pact.md")).toMatch(/^\[\[Low Quay#The harbour\]\]$/m);
    // The same picture twice in a note is one file.
    expect(fs.readdirSync(disk("farholm/_atlas/images")).sort()).toHaveLength(2);
  });

  it("gives players nothing that is the DM's", async () => {
    const shipped = await publish();
    expectNoSecrets(shipped);
    for (const open of ["ebb", "winter-end", "quay", "accent", "curly", "straight", "pell"]) {
      expect(shipped).toContain(`OPEN-${open}`);
    }
  });
});

describe("the second Sync", () => {
  it("offers what changed in the vault, and keeps what the DM did in the editor", async () => {
    // In the editor: a pin, another type, a tie, and a note of its own.
    const world = read(WORLD);
    const pins =
      "    pins:\n      - { note: low-quay, x: 40, y: 50, visibility: player }\n      - { note: salt-bone, x: 60, y: 50, visibility: player }\n";
    fs.writeFileSync(disk(WORLD), world + pins);
    const pell = "farholm/npcs/pell-marrow.md";
    fs.writeFileSync(disk(pell), read(pell).replace("atlas:\n", "atlas:\n  race: selkie\n"));
    const mine = "farholm/lore/my-own.md";
    fs.writeFileSync(disk(mine), "---\ntitle: My Own\natlas:\n  id: my-own\n  visibility: dm\n---\nVEIL-mine.\n"); // prettier-ignore

    // In the vault: edits, a rename, moves, a delete, and a new note with a taken name.
    put(vault, "03_Entities/NPCs/Pell Marrow.md", "---\natlas:\n  visibility: player\n---\nOPEN-pell-two. %%VEIL-pell-two%%\n"); // prettier-ignore
    put(vault, "02_Regions/Coast/Low Quay.md", "OPEN-quay-two. %%VEIL-quay-two%%\n");
    put(vault, "01_Lore/Comma Tags.md", "OPEN-comma-two.\n\n#dm-only VEIL-comma-two\n");
    fs.renameSync(inVault("01_Lore/The Long Ebb.md"), inVault("01_Lore/The Longest Ebb.md"));
    fs.renameSync(inVault("01_Lore/Ages/First/The Salt Oath.md"), inVault("01_Lore/The Salt Oath.md")); // prettier-ignore
    fs.renameSync(inVault("01_Lore/Table.md"), inVault("03_Entities/Table.md"));
    fs.renameSync(inVault("01_Lore/Code Block.md"), inVault("10_DMNotesAndSecrets/Code Block.md"));
    fs.rmSync(inVault("02_Regions/Inland/Salt & Bone.md"));
    put(vault, "01_Lore/My Own.md", "OPEN-other.\n");

    const before = new Set(first.lines.flatMap((l) => (l.ticked ? [] : [l.key])));
    const c = await check();
    const now = Object.fromEntries(
      c.lines.filter((l) => !before.has(l.key)).map((l) => [l.key, `${l.what} ${l.hold ?? (l.ticked ? "ticked" : "")}`]),
    ); // prettier-ignore
    expect(now).toEqual({
      "03_Entities/NPCs/Pell Marrow.md": "update local-edits",
      "02_Regions/Coast/Low Quay.md": "update ticked",
      "01_Lore/Comma Tags.md": "update dm-mark",
      "01_Lore/The Longest Ebb.md": "rename ticked",
      "01_Lore/The Salt Oath.md": "rename ticked",
      "03_Entities/Table.md": "rename vault-more-secret",
      "gone:01_Lore/Code Block.md": "gone ticked",
      "gone:02_Regions/Inland/Salt & Bone.md": "gone ",
      "01_Lore/My Own.md": "update written-here",
    });
    expect(lineOf(c, "gone:02_Regions/Inland/Salt & Bone.md").uses).toBe(1);

    await sync(c.lines.filter((l) => l.ticked));
    expect(read(WORLD)).toBe(world + pins);
    expect(read(pell)).toContain("race: selkie");
    expect(read(pell)).toContain("OPEN-pell. ");
    expect(read(mine)).toContain("VEIL-mine");
    expect(read("farholm/settlements/low-quay.md")).toContain("OPEN-quay-two");
    expect(read("farholm/lore/the-long-ebb.md")).toContain("title: The Longest Ebb");
    // Moved to a DM folder: gone here too, without a tick (R-118). One with a pin waits.
    expect(fs.existsSync(disk("farholm/lore/code-block.md"))).toBe(false);
    expect(fs.existsSync(disk("farholm/settlements/salt-bone.md"))).toBe(true);
    expect(read("farholm/lore/table.md")).toMatch(/visibility: dm/);

    // Ticked after a look, an edit from here still stays beside the vault's text.
    const again = await check();
    await sync([lineOf(again, "03_Entities/NPCs/Pell Marrow.md")]);
    expect(read(pell)).toContain("race: selkie");
    expect(read(pell)).toContain("OPEN-pell-two");
  });

  it("says that ticking the second of two notes with one name replaces the first", async () => {
    const [coast, inland] = ["Coast", "Inland"].map((f) => `02_Regions/${f}/The Old Mill.md`);
    await sync([lineOf(await check(), coast)]);
    const other = lineOf(await check(), inland);
    expect(other).toMatchObject({ what: "update", hold: "same-id", ticked: false });
    expect(words(other)).toContain("Ticking this puts it in that one's place.");
    expect(read("farholm/settlements/the-old-mill.md")).toContain("OPEN-mill-coast");
  });

  it("still gives players nothing that is the DM's", async () => {
    const shipped = await publish();
    expectNoSecrets(shipped);
    expect(shipped).toContain("OPEN-quay-two");
    expect(shipped).not.toContain("OPEN-table");
  });
});
