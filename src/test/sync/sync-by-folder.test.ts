// @vitest-environment node
/**
 * Sync goes by the folder (R-118): what a folder's choice, a move between folders and an unticked
 * line do to who sees a note. An invented vault is synced into a copy of the test world through the
 * editor's own routes. Every way something hidden could reach players has its own case.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { runBuild } from "../../../scripts/build-atlas";
import {
  importCheckRoute,
  importRoute,
  importStatusRoute,
  importTicksRoute,
  importUndoRoute,
} from "../../../scripts/atlas/editor-routes/import";
import { parseSyncArgs, runSyncCli } from "../../../scripts/atlas-sync";
import { LEFT_OUT_FILE } from "../../../scripts/atlas/syncLeftOut";
import { VAULT_NAMES_FILE } from "../../../scripts/atlas/vaultNames";
import { deriveSecretsFromVault } from "../../../scripts/check-derived-secrets";
import type { DevRoute } from "../../../scripts/vite-plugin-atlas-save";
import { VAULT_MEMORY_FILE } from "../../../scripts/atlas/vaultMemory";
import type { ImportCheck, ImportLine, ImportResult, ImportStatus } from "@/atlas/sync/importLine";
import { lineReasons, notReadText, saysHiddenText } from "@/editor/panels/importWords";
import { chooseFolders, forgetFolders, USUAL_FOLDERS } from "../helpers/vaultFolders";

const REPO = path.resolve(__dirname, "../../..");
const OATH = "01_Lore/The Oath.md";
const OATH_FILE = "quessaly/lore/the-oath.md";
const PIP = "03_Entities/Pip.md";
const PIP_FILE = "quessaly/lore/pip.md";
const WORLD = "quessaly/_atlas/world.yaml";

let tmp: string;
let root: string;
let vault: string;
const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");
const edit = (rel: string, from: string | RegExp, to: string) => {
  const text = read(rel);
  expect(text).toMatch(from);
  fs.writeFileSync(disk(rel), text.replace(from, to));
};
const inVault = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const move = (from: string, to: string) => {
  fs.mkdirSync(path.dirname(path.join(vault, to)), { recursive: true });
  fs.renameSync(path.join(vault, from), path.join(vault, to));
};
const choose = (choices: unknown) => chooseFolders(disk(""), choices);
const setHosting = (hosting: string) => {
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting }));
  }
};

const request = (over: object = {}) => ({
  world: "quessaly",
  vault: { root: vault, folders: [], ignore: [], ...over },
});
async function call<T>(route: DevRoute, body: object): Promise<T> {
  const reply = (await route.handle({ root, body } as unknown as Parameters<
    DevRoute["handle"]
  >[0])) as { status: number; json: T };
  expect(reply).toMatchObject({ status: 200 });
  return reply.json;
}
const check = (req = request()) => call<ImportCheck>(importCheckRoute, req);
const lineOf = async (id: string) => (await check()).lines.find((l) => l.id === id);
const sync = async (pick: (l: ImportLine) => boolean = (l) => l.ticked, req = request()) =>
  call<ImportResult>(importRoute, {
    ...req,
    picks: (await check(req)).lines.filter(pick).map(({ key, stamp }) => ({ key, stamp })),
  });
const untick = (...lines: (ImportLine | undefined)[]) =>
  call(importTicksRoute, { world: "quessaly", on: [], off: lines.map((l) => l!.mark) });
const command = (...more: string[]) =>
  runSyncCli(parseSyncArgs(["--write", vault, "--repo", root, "--world", "quessaly", ...more]));
const words = (l: ImportLine | undefined) => lineReasons(l!, "sync").join(" ");
const names = (): string[] =>
  JSON.parse(fs.readFileSync(path.join(root, VAULT_NAMES_FILE), "utf8")).worlds.quessaly;

const build = () => runBuild({ player: true, strict: true }, root);
/** Every text players get, from every campaign. */
async function shipped(): Promise<string> {
  const r = await build();
  expect(r, r.error).toMatchObject({ ok: true });
  const dir = path.join(root, ".atlas-campaigns");
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /[\\/]atlas[\\/].*\.json$/.test(f))
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-folder-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.cpSync(path.join(REPO, "content-next"), disk(""), { recursive: true });
  setHosting("private");
  choose(USUAL_FOLDERS);
  inVault(OATH, "Sworn at the ford.\n");
  inVault(PIP, "Pip sells rope.\n");
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("the choice per folder", () => {
  it("decides for a new note, the closest folder first, and for the hidden names the same", async () => {
    choose({ ...USUAL_FOLDERS, "01_Lore/Plans": "dm", "03_Entities/Known": "players", Prep: "skip" }); // prettier-ignore
    inVault("01_Lore/Plans/The Betrayal.md", "x\n");
    inVault("03_Entities/Known/Bel.md", "x\n");
    inVault("Prep/Night Raid.md", "x\n");
    inVault("Never Chosen/Odd Fellow.md", "x\n");
    const seen = Object.fromEntries((await check()).lines.map((l) => [l.title, l.visibility]));
    expect(seen).toEqual({
      "The Oath": "player",
      Pip: "dm",
      "The Betrayal": "dm",
      Bel: "player",
      "Odd Fellow": "dm",
    });
    await sync();
    expect(names()).toEqual(["Night Raid", "Odd Fellow", "Pip", "The Betrayal"]);
  });

  it("shows nobody anything while it is missing or damaged, whatever the folder is called", async () => {
    for (const broken of [undefined, null, "players", { "01_Lore": "Players" }]) {
      if (broken === undefined) forgetFolders(disk(""));
      else choose(broken);
      expect((await check()).lines.map((l) => l.visibility)).toEqual(["dm", "dm"]);
    }
    await sync();
    expect(names()).toEqual(["Pip", "The Oath"]);
    expect(await shipped()).not.toMatch(/The Oath|Sworn at/);
  });

  it("keeps the name of a note in a folder that isn't read from players", async () => {
    choose({ ...USUAL_FOLDERS, "03_Entities": "skip" });
    inVault(OATH, "Sworn at the ford by [[Pip]].\n");
    expect((await check()).lines.map((l) => l.id)).toEqual(["the-oath"]);
    await sync();
    expect(names()).toEqual(["Pip"]);
    const site = await shipped();
    expect(site).toContain("Sworn at the ford");
    expect(site).not.toMatch(/\bPip\b/);
  });

  it("copies no picture out of a folder that isn't read", async () => {
    choose({ ...USUAL_FOLDERS, "03_Entities/Plans": "skip" });
    inVault("03_Entities/Plans/lair.png", "x");
    inVault("Elsewhere/den.png", "x");
    inVault(OATH, "![[lair.png]] ![[den.png]]\n");
    expect((await sync()).skippedImages).toBe(2);
    expect(read(OATH_FILE)).not.toMatch(/lair|den\.png/);
  });

  it("takes the notes of a folder from players when it is DM only or not read from now on", async () => {
    for (const sees of ["dm", "skip"]) {
      choose(USUAL_FOLDERS);
      await sync();
      expect(read(OATH_FILE)).toMatch(/visibility: player/);
      choose({ ...USUAL_FOLDERS, "01_Lore": sees });
      expect(await lineOf("the-oath")).toMatchObject({ ticked: true, visibility: "dm", was: "player" }); // prettier-ignore
      await sync();
      expect(read(OATH_FILE)).toMatch(/visibility: dm/);
      expect(read(OATH_FILE)).toContain("Sworn at the ford");
      expect((await check()).lines).toEqual([]);
      expect(await shipped()).not.toMatch(/The Oath|Sworn at/);
    }
  });

  it("says how many synced notes are no longer read, and what happens to them", async () => {
    await sync();
    expect((await check()).notRead).toBeUndefined();
    choose({ ...USUAL_FOLDERS, "01_Lore": "skip", "03_Entities": "skip" });
    const before = (await check()).notRead!;
    expect(before).toEqual({ folders: ["01_Lore", "03_Entities"], count: 2, listed: 1, kept: 0 });
    expect(notReadText(before)).toBe(
      "2 notes in 01_Lore, 03_Entities are no longer read. They stay in the atlas. Players lose 1 of them only if you sync it ticked in the list.",
    );
    await sync();
    expect(notReadText((await check()).notRead!)).toBe(
      "2 notes in 01_Lore, 03_Entities are no longer read. They stay in the atlas, DM only.",
    );
  });

  it("says that players keep a note you showed them, though its folder isn't read", async () => {
    inVault(OATH, "---\nvisibility: dm\n---\nSworn at the ford.\n");
    await sync();
    edit(OATH_FILE, /^ {2}visibility: dm/m, "  visibility: player");
    choose({ ...USUAL_FOLDERS, "01_Lore": "skip" });
    const { notRead } = await check();
    expect(notReadText(notRead!)).toBe(
      "1 note in 01_Lore is no longer read. It stays in the atlas. Players keep it, because you showed it to them here.",
    );
  });

  it("hides everything when no folder is read any more, and takes nothing as deleted", async () => {
    await sync();
    choose(Object.fromEntries(Object.keys(USUAL_FOLDERS).map((f) => [f, "skip"])));
    const c = await check();
    expect(c.otherVault).toBeUndefined();
    expect(c.lines).toMatchObject([{ id: "the-oath", hideOnly: "not-read", ticked: true }]);
    await sync();
    expect(read(OATH_FILE)).toMatch(/visibility: dm/);
    expect(fs.existsSync(disk(PIP_FILE))).toBe(true);
  });

  it("hides the notes of a renamed folder until the DM chooses again, and then shows them", async () => {
    await sync();
    move("01_Lore", "Tales");
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true, visibility: "dm" });
    await sync();
    expect(read(OATH_FILE)).toMatch(/visibility: dm/);
    choose({ ...USUAL_FOLDERS, Tales: "players" });
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true, visibility: "player" });
    await sync();
    expect(await shipped()).toContain("Sworn at the ford");
  });

  it("is what the saved file says, not the request, once the atlas is private", async () => {
    const sees = { "03_Entities": "players" };
    expect((await check(request({ sees }))).lines.find((l) => l.id === "pip")!.visibility).toBe("dm"); // prettier-ignore
    setHosting("public");
    expect((await check(request({ sees }))).lines.find((l) => l.id === "pip")!.visibility).toBe("player"); // prettier-ignore
  });

  it("never ships itself", async () => {
    choose({ ...USUAL_FOLDERS, "11_Zorvex Plans": "skip" });
    await sync();
    expect(await shipped()).not.toMatch(/vaultFolders|01_Lore|Zorvex/);
  });
});

describe("a hidden folder inside one for players that gets another name", () => {
  const SECRET = "01_Lore/Plans/Zorvane.md";
  const OLD = "01_Lore/Old/Bel.md";
  const run = (...more: string[]) =>
    runSyncCli(parseSyncArgs(["--write", vault, "--repo", root, "--world", "quessaly", ...more]));

  describe.each(["dm", "skip"])("on %s", (sees) => {
    const folders = { ...USUAL_FOLDERS, "01_Lore/Plans": sees };
    beforeEach(async () => {
      fs.mkdirSync(path.join(vault, "04_Factions"));
      choose(folders);
      inVault(SECRET, "Zorvane is the traitor.\n");
      inVault(OLD, "Bel mends nets.\n");
      await sync();
      expect(await shipped()).not.toContain("Zorvane");
    });

    it.each(["01_Lore/Schemes", "02_Regions/Plans", "01_Lore/Old/Schemes"])(
      "stays hidden as %s, its names too, until the DM chooses",
      async (to) => {
        move("01_Lore/Plans", to);
        inVault(OATH, "Sworn at the ford by [[Zorvane]].\n");
        const c = await check();
        expect(c.lines.find((l) => l.id === "zorvane")?.visibility ?? "dm").toBe("dm");
        expect(c).toMatchObject({ lostFolders: ["01_Lore/Plans"], unsureFolders: [to] });
        await sync();
        expect(names()).toContain("Zorvane");
        const site = await shipped();
        expect(site).toContain("Sworn at the ford");
        expect(site).not.toMatch(/Zorvane|traitor/);
        // The next Sync knows no better, and a new note in there is hidden as well.
        inVault(`${to}/Night Raid.md`, "At dawn.\n");
        expect(await lineOf("night-raid")).toMatchObject({ visibility: "dm" });
        choose({ ...USUAL_FOLDERS, [to]: "players" });
        expect(await lineOf("zorvane")).toMatchObject({ visibility: "player", ticked: true });
      },
    );

    it("takes nothing from the folders that were for players before", async () => {
      move("01_Lore/Plans", "01_Lore/Schemes");
      inVault(OLD, "Bel mends nets and sails.\n");
      expect(await lineOf("bel")).toMatchObject({ visibility: "player", ticked: true });
      inVault("01_Lore/Old/Cor.md", "x\n");
      expect(await lineOf("cor")).toMatchObject({ visibility: "player" });
      // A new folder may be the hidden one, until the DM forgets that choice.
      inVault("01_Lore/New/Dun.md", "x\n");
      expect(await lineOf("dun")).toMatchObject({ visibility: "dm" });
      choose(USUAL_FOLDERS);
      await check(request({ forget: ["01_Lore/Plans"] }));
      expect(await lineOf("dun")).toMatchObject({ visibility: "player" });
    });

    it("isn't shown by the command, which says why", async () => {
      move("01_Lore/Plans", "01_Lore/Schemes");
      const out = await run();
      expect(out).toMatch(/01_Lore\/Plans is gone.*rename it\?.*01_Lore\/Schemes is DM only/);
      expect(await shipped()).not.toMatch(/Zorvane|traitor/);
    });
  });
});

describe("what the panel needs before a hidden folder is forgotten", () => {
  beforeEach(() => void fs.mkdirSync(path.join(vault, "04_Factions")));

  it("counts the notes that would go to players, and names the highest new folder too", async () => {
    choose({ ...USUAL_FOLDERS, "01_Lore/Plans": "dm" });
    inVault("01_Lore/Plans/Deep/Zorvane.md", "Zorvane is the traitor.\n");
    inVault("01_Lore/Plans/Deep/Mara.md", "Mara pays him.\n");
    inVault("01_Lore/Plans/Deep/Quill.md", "---\nvisibility: dm\n---\nA spy.\n");
    await sync();
    move("01_Lore/Plans", "01_Lore/Schemes");
    const c = await check();
    expect(c.unsureFolders).toEqual(["01_Lore/Schemes", "01_Lore/Schemes/Deep"]);
    // The third says itself that it is for the DM.
    expect(c.unsureNotes).toBe(2);
  });

  it("leaves a moved DM note unticked when its new folder has no choice of its own", async () => {
    await sync();
    inVault("01_Lore/Towns/Bel.md", "x\n");
    await sync();
    move(PIP, "01_Lore/Towns/Pip.md");
    expect(await lineOf("pip")).toMatchObject({
      visibility: "player",
      was: "dm",
      ticked: false,
      folderAbove: "01_Lore",
    });
    expect(words(await lineOf("pip"))).toMatch(/was DM only.*goes by 01_Lore.*Tick it/);
    // And at the next Check, after a Sync of the rest.
    inVault("01_Lore/Towns/Cor.md", "y\n");
    await sync();
    expect(await lineOf("pip")).toMatchObject({ ticked: false });
    expect(await shipped()).not.toContain("sells rope");
    choose({ ...USUAL_FOLDERS, "01_Lore/Towns": "players" });
    expect(await lineOf("pip")).toMatchObject({ ticked: true });
  });
});

describe("the name of something hidden in the plain text of a note for players", () => {
  it("is on the line before the Sync, and it is what the build then refuses", async () => {
    inVault("03_Entities/Zorvane Kell.md", "The traitor.\n");
    inVault(OATH, "Sworn at the ford. Zorvane Kell held the rope.\n");
    expect((await lineOf("the-oath"))!.hiddenNames).toEqual(["Zorvane Kell"]);
    expect(words(await lineOf("the-oath"))).toMatch(
      /"Zorvane Kell"\. You can't publish while that name is hidden/,
    );
    await sync();
    const r = await build();
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toContain('title "Zorvane Kell"');
  });

  it("names an unchanged note that is not in the list, when the Sync hides a name in it", async () => {
    inVault("01_Lore/Grey Duke.md", "A man of few words.\n");
    inVault("01_Lore/Lantern Road.md", "It was paid for by the Grey Duke.\n");
    await sync();
    expect((await check()).saysHidden).toBeUndefined();

    move("01_Lore/Grey Duke.md", "03_Entities/Grey Duke.md");
    const found = await check();
    expect(found.lines.map((l) => l.id)).toEqual(["grey-duke"]);
    expect(found.saysHidden).toEqual([{ title: "Lantern Road", names: ["Grey Duke"] }]);
    expect(saysHiddenText(found.saysHidden!)).toBe(
      'Lantern Road says "Grey Duke", which players don\'t get. Change it in Obsidian, or publishing stops.',
    );

    await sync();
    expect(await build()).toMatchObject({ ok: false });
    // The atlas itself hides the name by now, so this Sync changes nothing about it.
    expect((await check()).saysHidden).toBeUndefined();
  });

  it("names it for a new note of the DM's too, and says when its text is from the atlas", async () => {
    inVault("01_Lore/Lantern Road.md", "It was paid for by Zorvane Kell.\n");
    await sync();
    edit("quessaly/lore/lantern-road.md", "paid for", "built");
    inVault("03_Entities/Zorvane Kell.md", "A rival.\n");
    const { saysHidden } = await check();
    expect(saysHiddenText(saysHidden!)).toBe(
      'Lantern Road says "Zorvane Kell", which players don\'t get. Change it in the atlas, or publishing stops.',
    );
  });

  it("isn't said of a link, a hidden part or a note for the DM, which players don't read", async () => {
    inVault("03_Entities/Zorvane Kell.md", "The traitor. Zorvane Kell lies.\n");
    inVault(OATH, "By [[Zorvane Kell]] and [[Zorvane Kell|him]]. %%Zorvane Kell lies.%%\n");
    for (const l of (await check()).lines) expect(l.hiddenNames).toBeUndefined();
    await sync();
    expect(await shipped()).not.toContain("Zorvane");
  });

  it("counts a note the Sync archives, and one that Sync doesn't read", async () => {
    choose({ ...USUAL_FOLDERS, Prep: "skip" });
    inVault("03_Entities/Zorvane Kell.md", "The traitor.\n");
    inVault("Prep/Night Raid.md", "At dawn.\n");
    await sync();
    fs.rmSync(path.join(vault, "03_Entities/Zorvane Kell.md"));
    inVault(OATH, "Zorvane Kell led the Night Raid.\n");
    expect((await lineOf("the-oath"))!.hiddenNames).toEqual(["Night Raid", "Zorvane Kell"]);
    await sync();
    const secrets = deriveSecretsFromVault(path.join(root, "atlas.next.config.json"), "main");
    expect(secrets.map((s) => s.name)).toEqual(expect.arrayContaining(["Night Raid", "Zorvane Kell"])); // prettier-ignore
  });
});

it("names the notes that are in no folder, and the ones that are gone", async () => {
  inVault("Inbox.md", "Loose.\n");
  await sync();
  fs.rmSync(path.join(vault, PIP));
  const c = await check();
  expect(c.looseNotes).toEqual(["Inbox.md"]);
  expect(c.notWhole).toMatchObject({ deleted: [PIP], stops: false });
});

describe("a hidden note that gets another name (R-131)", () => {
  const TOBIN = "03_Entities/Tobin.md";

  it("is only a rename, and its old name stays hidden", async () => {
    await sync();
    move(PIP, TOBIN);
    for (const after of [[], []] as const) {
      const c = await check();
      expect(c.lines.map((l) => l.what)).toEqual(["rename", ...after]);
      expect(c.notWhole).toBeUndefined();
    }
    await sync();
    const c = await check();
    expect(c).toMatchObject({ lines: [] });
    expect(c.notWhole).toBeUndefined();
    expect(names()).toEqual(expect.arrayContaining(["Pip", "Tobin"]));
    // Another note that is gone is asked about alone, and the answer frees only its name.
    inVault("03_Entities/Mara.md", "Mara sells tar.\n");
    await sync();
    fs.rmSync(path.join(vault, "03_Entities/Mara.md"));
    const { notWhole } = await check();
    expect(notWhole).toMatchObject({ deleted: ["03_Entities/Mara.md"] });
    const said = await check(request({ whole: true, gone: notWhole!.deleted }));
    expect(said.notWhole).toBeUndefined();
    expect(names()).toContain("Pip");
    expect(names()).not.toContain("Mara");
  });

  it("is asked about when a note for players says the old name, which the answer frees", async () => {
    const ZORVANE = "03_Entities/Zorvane Kell.md";
    inVault(ZORVANE, "The traitor.\n");
    await sync();
    move(ZORVANE, TOBIN);
    await sync();
    inVault(OATH, "Sworn at the ford by Zorvane Kell.\n");
    const { notWhole } = await check();
    expect(notWhole).toMatchObject({ deleted: [ZORVANE], stops: false, canSay: true });
    expect(notWhole!.why).toMatch(/^Zorvane Kell has another name/);
    expect(names()).toContain("Zorvane Kell");
    const c = await check(request({ whole: true, gone: notWhole!.deleted }));
    expect(c.notWhole).toBeUndefined();
    expect(names()).not.toContain("Zorvane Kell");
    expect((await check()).notWhole).toBeUndefined();
  });

  it("one that came while every other note was missing is remembered too (R-132)", async () => {
    choose({ ...USUAL_FOLDERS, Prep: "skip" });
    await sync();
    const KELL = "Prep/Zorvane Kell.md";
    for (const p of [OATH, PIP]) fs.rmSync(path.join(vault, p));
    inVault(KELL, "The traitor.\n");
    await check();
    fs.rmSync(path.join(vault, KELL));
    inVault(OATH, "Sworn at the ford by [[Zorvane Kell]].\n");
    inVault(PIP, "Pip sells rope.\n");
    expect((await check()).notWhole).toMatchObject({ stops: false, canSay: true, deleted: [KELL] });
    await sync((l) => l.id === "the-oath");
    expect(names()).toContain("Zorvane Kell");
    expect(await shipped()).not.toContain("Zorvane Kell");
    // One answer, and it isn't asked again.
    const said = await check(request({ whole: true, gone: [KELL] }));
    expect(said.notWhole).toBeUndefined();
    expect(names()).not.toContain("Zorvane Kell");
    expect((await check()).notWhole).toBeUndefined();
  });

  it("one whose name another hidden note took over is asked about once that one drops it (R-132)", async () => {
    choose({ ...USUAL_FOLDERS, Prep: "skip" });
    const KELL = "Prep/Zorvane Kell.md";
    inVault(KELL, "The traitor.\n");
    await sync();
    fs.rmSync(path.join(vault, KELL));
    inVault("Prep/Plans.md", "---\naliases: [Zorvane Kell]\n---\nSoon.\n");
    expect((await check()).notWhole).toBeUndefined();
    inVault("Prep/Plans.md", "Soon.\n");
    expect((await check()).notWhole).toMatchObject({ deleted: [KELL] });
    expect(names()).toContain("Zorvane Kell");
  });

  it("one that moved to another folder isn't asked about, then or later (R-132)", async () => {
    choose({ ...USUAL_FOLDERS, Prep: "skip" });
    inVault("Prep/Zorvane Kell.md", "---\naliases: [The Heron]\n---\nThe traitor.\n");
    await sync();
    move("Prep/Zorvane Kell.md", "Prep/Old/Zorvane Kell.md");
    expect((await check()).notWhole).toBeUndefined();
    inVault("Prep/Old/Zorvane Kell.md", "The traitor.\n");
    expect((await check()).notWhole).toBeUndefined();
    expect(names()).not.toContain("The Heron");
  });

  describe("whose file can't be read any more (R-132)", () => {
    const KELL = "Prep/Zorvane Kell.md";
    const TEXT = "---\naliases: [The Heron]\n---\nThe traitor.\n";
    beforeEach(async () => {
      choose({ ...USUAL_FOLDERS, Prep: "skip" });
      inVault(KELL, TEXT);
      await sync();
      inVault(OATH, "Sworn at the ford by [[The Heron]].\n");
    });
    const heronIsKept = async () => {
      expect(names()).toContain("The Heron");
      await sync((l) => l.id === "the-oath");
      expect(await shipped()).not.toContain("The Heron");
    };

    it("larger than 1 MB: it keeps its names, and other notes can still be let go", async () => {
      inVault("Prep/Raid.md", "Soon.\n");
      await check();
      inVault(KELL, TEXT + "x".repeat(1024 * 1024));
      fs.rmSync(path.join(vault, "Prep/Raid.md"));
      expect((await check()).notWhole).toMatchObject({ deleted: ["Prep/Raid.md"] });
      await check(request({ whole: true, gone: ["Prep/Raid.md"] }));
      expect(names()).not.toContain("Raid");
      await heronIsKept();
      // Read again, it has the names it has.
      inVault(KELL, "The traitor.\n");
      expect((await check()).notWhole).toBeUndefined();
      expect(names()).not.toContain("The Heron");
    });

    it("nor when only the list of before knows its names", async () => {
      inVault(KELL, TEXT + "x".repeat(1024 * 1024));
      fs.rmSync(path.join(root, VAULT_MEMORY_FILE));
      await check();
      await check(request({ whole: true }));
      expect((await check()).notWhole).toBeUndefined();
      await heronIsKept();
    });

    it("a link: it keeps them too", async () => {
      const abs = path.join(vault, KELL);
      fs.renameSync(abs, path.join(tmp, "elsewhere.md"));
      fs.symlinkSync(path.join(tmp, "elsewhere.md"), abs);
      expect((await check()).notWhole).toBeUndefined();
      await heronIsKept();
    });

    it("empty: it is asked about, and one answer lets them go", async () => {
      inVault(KELL, "");
      const { notWhole } = await check();
      expect(notWhole).toMatchObject({ stops: false, canSay: true, deleted: [KELL] });
      expect(notWhole!.why).toMatch(/isn't in your vault any more, or is empty/);
      expect(notWhole!.why).toMatch(/may also come from another folder you checked before\./);
      await heronIsKept();
      expect((await check(request({ whole: true, gone: [KELL] }))).notWhole).toBeUndefined();
      expect(names()).toContain("Zorvane Kell");
      expect(names()).not.toContain("The Heron");
      expect((await check()).notWhole).toBeUndefined();
    });

    it("empty or too large in a folder for players, and it said itself that it is hidden", async () => {
      const TAGGED = "03_Entities/Zorvane.md";
      choose({ ...USUAL_FOLDERS, "03_Entities": "players" });
      inVault(TAGGED, "---\natlas: { visibility: dm }\n---\nx\n");
      await check();
      for (const text of ["", "x".repeat(1024 * 1024 + 1)]) {
        inVault(TAGGED, text);
        await check();
        expect(names()).toContain("Zorvane");
      }
    });

    it("a new empty note is only that", async () => {
      inVault("Prep/Idea.md", "");
      expect((await check()).notWhole).toBeUndefined();
      expect((await check()).notWhole).toBeUndefined();
      expect(names()).toContain("Idea");
    });
  });

  describe("and most of the vault is deleted too", () => {
    const KELL = "Prep/Zorvane Kell.md";
    const SOME = ["Ann", "Bob", "Cid", "Dov", "Eli"].map((n) => `03_Entities/${n}.md`);
    const rm = (p: string) => fs.rmSync(path.join(vault, p));
    beforeEach(async () => {
      choose({ ...USUAL_FOLDERS, Prep: "skip" });
      for (const p of SOME) inVault(p, `${p} is somebody.\n`);
      inVault(KELL, "The traitor.\n");
      await sync();
      SOME.forEach(rm);
    });
    /** A hidden note goes after the DM answered: it is asked about, and its name stays hidden. */
    const kellIsKept = async () => {
      expect(names()).toContain("Zorvane Kell");
      rm(KELL);
      inVault(OATH, "Sworn at the ford by [[Zorvane Kell]].\n");
      expect((await check()).notWhole).toMatchObject({ deleted: [KELL] });
      expect(names()).toContain("Zorvane Kell");
      await sync((l) => l.id === "the-oath");
      expect(await shipped()).not.toContain("Zorvane");
    };
    const whole = async () => {
      expect((await check()).notWhole).toMatchObject({ canSay: true });
      expect((await check(request({ whole: true }))).notWhole).toBeUndefined();
      expect(names()).not.toContain("Ann");
      expect(names()).toContain("Pip");
    };

    it("nothing is lost when the DM answers after the Sync, once or twice", async () => {
      move(PIP, TOBIN);
      await sync();
      await whole();
      await check(request({ whole: true }));
      await kellIsKept();
    });

    it("nor before it", async () => {
      move(PIP, TOBIN);
      await whole();
      await sync();
      await kellIsKept();
    });

    it("nor with two renames, one after the answer", async () => {
      move(PIP, TOBIN);
      await sync();
      await whole();
      move(TOBIN, "03_Entities/Wat.md");
      await sync();
      expect(names()).toEqual(expect.arrayContaining(["Pip", "Tobin"]));
      await kellIsKept();
    });

    it("nor by a look in another vault and back", async () => {
      move(PIP, TOBIN);
      await sync();
      await whole();
      const other = path.join(tmp, "other");
      fs.mkdirSync(path.join(other, "01_Lore"), { recursive: true });
      fs.writeFileSync(path.join(other, "01_Lore/Elsewhere.md"), "Another world.\n");
      await check(request({ root: other }));
      expect((await check()).notWhole).toBeUndefined();
      expect(names()).toContain("Pip");
      await kellIsKept();
    });

    it("nor a note that came and went before the answer, which the question then names", async () => {
      expect((await check()).notWhole).toMatchObject({ canSay: true });
      inVault("Prep/Mara.md", "Mara sells tar.\n");
      await check();
      rm("Prep/Mara.md");
      for (const p of SOME) inVault(p, `${p} is somebody.\n`);
      expect((await check()).notWhole).toMatchObject({ deleted: ["Prep/Mara.md"] });
      expect(names()).toContain("Mara");
    });
  });

  it("the answer for one note frees no other that went since the question", async () => {
    inVault("03_Entities/Mara.md", "Mara sells tar.\n");
    await sync();
    fs.rmSync(path.join(vault, PIP));
    const { notWhole } = await check();
    fs.rmSync(path.join(vault, "03_Entities/Mara.md"));
    const c = await check(request({ whole: true, gone: notWhole!.deleted }));
    expect(c.notWhole).toMatchObject({ deleted: ["03_Entities/Mara.md"] });
    expect(names()).toContain("Mara");
    await check(request({ whole: true, gone: c.notWhole!.deleted }));
    expect(names()).not.toContain("Mara");
    expect(names()).not.toContain("Pip");
  });

  it("is asked about as before when Sync can only guess which note it was", async () => {
    fs.rmSync(path.join(vault, PIP));
    inVault("03_Entities/A.md", "Still to write.\n");
    inVault("03_Entities/B.md", "Still to write.\n");
    await sync();
    move("03_Entities/A.md", "03_Entities/C.md");
    move("03_Entities/B.md", "03_Entities/D.md");
    expect((await check()).notWhole).toMatchObject({ canSay: true });
  });
});

describe("a hidden folder that is still there, or was never chosen for", () => {
  // Every folder on DM only is in the vault, or that one would be the one that is gone.
  beforeEach(() => void fs.mkdirSync(path.join(vault, "04_Factions")));

  it("isn't called gone when it only has no notes any more", async () => {
    choose({ ...USUAL_FOLDERS, "01_Lore/Plots": "dm" });
    inVault("01_Lore/Plots/Raid.md", "At dawn.\n");
    await sync();
    move("01_Lore/Plots/Raid.md", "03_Entities/Raid.md");
    inVault("01_Lore/Towns/Bel.md", "x\n");
    const c = await check();
    expect(c.lostFolders).toBeUndefined();
    expect(c.lines.find((l) => l.id === "bel")).toMatchObject({ visibility: "player" });
  });

  it("counts as lost too when it was under Never read and has another name", async () => {
    const req = request({ ignore: ["01_Lore/Plots", "*draft*.md"] });
    inVault("01_Lore/Plots/Old.md", "x\n");
    const before = await check(req);
    expect(before.lostFolders).toBeUndefined();
    await sync(undefined, req);
    fs.renameSync(path.join(vault, "01_Lore/Plots"), path.join(vault, "01_Lore/Schemes"));
    inVault("01_Lore/Schemes/Raid.md", "At dawn.\n");
    const c = await check(req);
    expect(c.lines.find((l) => l.id === "raid")).toMatchObject({ visibility: "dm" });
    expect(c).toMatchObject({ lostFolders: ["01_Lore/Plots"], unsureFolders: ["01_Lore/Schemes"] });
    await sync(undefined, req);
    expect(names()).toContain("Raid");
    expect(await shipped()).not.toMatch(/At dawn|\bRaid\b/);
    expect(await command("--ignore", "01_Lore/Plots")).toMatch(
      /hidden folder 01_Lore\/Plots is gone/,
    );
    // The DM has looked: from then on it is a folder like any other.
    const looked = await check(request({ ignore: req.vault.ignore, forget: ["01_Lore/Plots"] }));
    expect(looked.lostFolders).toBeUndefined();
    expect((await check(req)).lines.find((l) => l.id === "raid")).toMatchObject({ visibility: "player" }); // prettier-ignore
  });

  it.each([
    ["a name that is in two places", ["Secrets"], "Secrets"],
    ["a pattern for any place", ["**/Secrets/**"], "Secrets"],
    ["a pattern for its notes", ["**/Secrets/*.md"], "Secrets"],
    ["a pattern for some of its notes", ["**/Secrets/P*.md"], "Secrets"],
    ["a built-in name", [], "_dm"],
  ])("counts as lost when %s hid it", async (_, ignore, name) => {
    const req = request({ ignore });
    inVault(`01_Lore/North/${name}/Pact.md`, "x\n");
    inVault(`01_Lore/South/${name}/Plan.md`, "x\n");
    await sync(undefined, req);
    inVault("01_Lore/Towns/Bel.md", "x\n");
    const of = async (id: string) => (await check(req)).lines.find((l) => l.id === id);
    // Nothing hidden is gone, so a new folder needs no click.
    expect(await of("bel")).toMatchObject({ visibility: "player", ticked: true });
    move(`01_Lore/South/${name}`, "01_Lore/South/Later");
    for (let n = 0; n < 2; n++) {
      const c = await check(req);
      expect(c).toMatchObject({ lostFolders: [`01_Lore/South/${name}`], unsureFolders: ["01_Lore/South/Later"] }); // prettier-ignore
      expect(c.lines.find((l) => l.id === "plan")).toMatchObject({ visibility: "dm" });
      expect(c.lines.find((l) => l.id === "bel")).toMatchObject({ visibility: "player" });
    }
  });

  describe("counts as lost too after most notes of a young vault got another name", () => {
    const req = () => request({ ignore: ["Secrets"] });
    const synced = async () => {
      const c = await check(req());
      await sync(undefined, req());
      return c;
    };
    /** Hidden folders made after the names changed, one of which gets another name. */
    const renameSecrets = async () => {
      inVault("01_Lore/North/Secrets/Pact.md", "Signed at night.\n");
      inVault("01_Lore/South/Secrets/Plan.md", "Zorvane pays the guard.\n");
      expect((await check(req())).lines).toEqual([]);
      move("01_Lore/South/Secrets", "01_Lore/South/Later");
      const c = await check(req());
      expect(c.lines.find((l) => l.id === "plan")).toMatchObject({ visibility: "dm" });
      expect(c).toMatchObject({ lostFolders: ["01_Lore/South/Secrets"], unsureFolders: ["01_Lore/South/Later"] }); // prettier-ignore
      await sync(undefined, req());
      expect(await shipped()).not.toContain("Zorvane");
    };
    beforeEach(async () => {
      fs.rmSync(path.join(vault, OATH));
      inVault("01_Lore/Untitled.md", "A ford in the river.\n");
      inVault("01_Lore/Untitled 1.md", "The mill grinds rye.\n");
      await synced();
    });

    it("that Sync followed, time and again", async () => {
      let [ford, mill] = ["Untitled", "Untitled 1"];
      for (const n of ["", " Two", " Three"]) {
        move(`01_Lore/${ford}.md`, `01_Lore/Ford${n}.md`);
        move(`01_Lore/${mill}.md`, `01_Lore/Mill${n}.md`);
        [ford, mill] = [`Ford${n}`, `Mill${n}`];
        const c = await synced();
        expect(c.lines.map((l) => l.what)).toEqual(["rename", "rename"]);
        expect(c.notWhole).toBeUndefined();
      }
      await renameSecrets();
    });

    it("and another text, so that it may be another vault", async () => {
      fs.rmSync(path.join(vault, "01_Lore/Untitled.md"));
      fs.rmSync(path.join(vault, "01_Lore/Untitled 1.md"));
      inVault("01_Lore/Ford.md", "Shallow in summer.\n");
      inVault("01_Lore/Mill.md", "It burned down.\n");
      expect((await synced()).notWhole).toMatchObject({ canSay: true });
      await renameSecrets();
    });
  });

  it("stops the check when what it remembers is damaged", async () => {
    await check();
    fs.writeFileSync(path.join(root, VAULT_MEMORY_FILE), "{");
    const reply = await importCheckRoute.handle({ root, body: request() } as never);
    expect(reply).toMatchObject({ status: 409 });
    expect(JSON.stringify(reply)).toMatch(/Delete it, check again/);
  });
});

describe("a picture in a note for players", () => {
  const MINE = "01_Lore/Images/map.png";
  const DMS = "03_Entities/Maps/map.png";
  const drawn = { players: "#00ff00", dm: "#ff0000", redrawn: "#0000ff" };
  const inPicture = async (rel: string, colour: string) => {
    fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
    const px = { width: 8, height: 8, channels: 3, background: colour } as const;
    await sharp({ create: px }).png().toFile(path.join(vault, rel));
  };
  /** The colours of the pictures the atlas got for the note, as red, green or blue. */
  const got = async () => {
    const dir = disk("quessaly/_atlas/images");
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("the-oath"));
    const most = async (f: string) => {
      const { channels } = await sharp(fs.readFileSync(path.join(dir, f))).stats();
      const means = channels.slice(0, 3).map((c) => c.mean);
      return ["red", "green", "blue"][means.indexOf(Math.max(...means))];
    };
    return (await Promise.all(files.map(most))).sort();
  };
  beforeEach(async () => {
    fs.mkdirSync(path.join(vault, "04_Factions"));
    choose({ ...USUAL_FOLDERS, "01_Lore/Plots": "dm" });
    inVault("01_Lore/Plots/Raid.md", "At dawn.\n");
    inVault(OATH, "Sworn at the ford. ![[map.png]]\n");
    await inPicture(MINE, drawn.players);
  });

  const LOSE: [string, () => void][] = [
    ["is unsure", () => move("01_Lore/Plots", "01_Lore/Schemes")],
    ["isn't read", () => choose({ ...USUAL_FOLDERS, "01_Lore/Images": "skip" })],
  ];
  it.each(LOSE)("is never the DM's with the same name, when its own folder %s", async (_, act) => {
    await sync();
    await inPicture(DMS, drawn.dm);
    act();
    // The same text: players keep what they have, and there is nothing to ask.
    expect(await lineOf("the-oath")).toBeUndefined();
    inVault(OATH, "Sworn twice. ![[map.png]]\n");
    await sync();
    await command("--skip-held");
    expect(await got()).toEqual(["green"]);
  });

  it("is asked about when its name is in a folder for the DM too, by the command as well", async () => {
    await inPicture(DMS, drawn.dm);
    const l = await lineOf("the-oath");
    expect(l).toMatchObject({ hold: "picture-unsure", ticked: false });
    expect(words(l)).toMatch(/more than one picture called "map\.png".*01_Lore\/Images\/map\.png/);
    // The example is never the DM's, also when that one comes first.
    await inPicture("00_Plans/map.png", drawn.dm);
    choose({ ...USUAL_FOLDERS, "00_Plans": "dm" });
    expect(words(await lineOf("the-oath"))).toContain(`such as ![[${MINE}]]`);
    choose({ ...USUAL_FOLDERS, "00_Plans": "dm", "01_Lore/Images": "dm" });
    expect(words(await lineOf("the-oath"))).toMatch(/None of them is\./);
    expect(words(await lineOf("the-oath"))).not.toContain("such as");
    choose({ ...USUAL_FOLDERS, "00_Plans": "dm" });
    await expect(command()).rejects.toThrow(/Nothing was saved/);
    // Ticked all the same: without the picture, and the result says so.
    const r = await sync((x) => x.id === "the-oath");
    expect(r.leftOut).toMatchObject([{ picture: "map.png", why: "several" }]);
    expect(await got()).toEqual([]);
    expect(read(OATH_FILE)).not.toContain("map.png");
    inVault(OATH, `Sworn at the ford. ![[${MINE}]]\n`);
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true });
    await sync();
    expect(await got()).toEqual(["green"]);
  });

  it("is asked about when it is in a folder nobody chose for, and the DM has one too", async () => {
    fs.rmSync(path.join(vault, MINE));
    await inPicture("Art/map.png", drawn.players);
    await inPicture(DMS, drawn.dm);
    expect(await lineOf("the-oath")).toMatchObject({ hold: "picture-unsure", ticked: false });
  });

  it("isn't asked about in a part for the DM, or in a note for the DM", async () => {
    await inPicture(DMS, drawn.dm);
    inVault(OATH, "Sworn at the ford. %%![[map.png]]%%\n");
    inVault(PIP, "Pip sells rope. ![[map.png]]\n");
    const { lines } = await check();
    expect(lines.filter((l) => l.unsurePictures)).toEqual([]);
    await sync();
    expect(read(PIP_FILE)).toMatch(/!\[\[pip-1/);
    // The day its folder shows it to players it is.
    move(PIP, "01_Lore/Pip.md");
    expect(await lineOf("pip")).toMatchObject({ hold: "picture-unsure", ticked: false });
  });

  it.each(["a %% part", "a folder that is gone"])(
    "isn't one players have when it stood in %s",
    async (how) => {
      fs.rmSync(path.join(vault, MINE));
      const at = how === "a %% part" ? DMS : "01_Lore/Plots/map.png";
      await inPicture(at, drawn.dm);
      inVault(OATH, "Sworn at the ford. %% ![[map.png]] %%\n");
      await sync();
      expect(await got()).toEqual(["red"]);
      if (at === DMS) await inPicture(MINE, drawn.players);
      else move("01_Lore/Plots", "01_Lore/Schemes");
      inVault(OATH, "Sworn at the ford. ![[map.png]]\n");
      expect(await lineOf("the-oath")).toMatchObject({ hold: "picture-unsure", ticked: false });
      await sync((l) => l.id === "the-oath");
      expect(read(OATH_FILE)).not.toContain("![[");
    },
  );

  it("stays while a hidden folder is gone, and a redrawn one waits and names its folder", async () => {
    await sync();
    move("01_Lore/Plots", "01_Lore/Schemes");
    inVault(OATH, "Sworn twice. ![[map.png]]\n");
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true });
    expect((await sync()).skippedImages).toBe(0);
    expect(read(OATH_FILE)).toMatch(/!\[\[the-oath-1/);
    inVault(OATH, "Sworn again. ![[map.png]]\n");
    expect((await sync()).skippedImages).toBe(0);
    move("01_Lore/Images", "01_Lore/Art");
    await inPicture("01_Lore/Art/map.png", drawn.redrawn);
    inVault(OATH, "Sworn for good. ![[map.png]]\n");
    const c = await check();
    expect(c.lines.find((l) => l.id === "the-oath")).toMatchObject({ hold: "picture-unsure", ticked: false }); // prettier-ignore
    expect(c.unsureFolders).toEqual(["01_Lore/Art", "01_Lore/Schemes"]);
    choose({ ...USUAL_FOLDERS, "01_Lore/Plots": "dm", "01_Lore/Art": "players" });
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true });
    await sync();
    expect(await got()).toEqual(["blue", "green"]);
  });
});

it("says dm only on proof, for a world that was synced before folders were remembered", async () => {
  inVault("02_Regions/Bel.md", "---\natlas: { visibility: player }\n---\nBel mends nets.\n");
  await sync();
  forgetFolders(disk(""));
  const map = path.join(root, ".local-atlas/sync-map.json");
  const old = JSON.parse(fs.readFileSync(map, "utf8"));
  for (const e of Object.values<{ vaultAsks?: string }>(old.worlds.quessaly))
    if (e.vaultAsks === "folder:player") delete e.vaultAsks;
  fs.writeFileSync(map, JSON.stringify(old));
  edit(OATH_FILE, /\n +asks: .*/, "");
  const { syncedFolders } = await call<ImportStatus>(importStatusRoute, {});
  expect(syncedFolders).toEqual({
    quessaly: { "01_Lore": "synced", "02_Regions": "synced", "03_Entities": "dm" },
  });
});

it("tells the panel what the notes remember of their folders, for a world without choices", async () => {
  await sync();
  const synced = async () => (await call<ImportStatus>(importStatusRoute, {})).syncedFolders;
  expect(await synced()).toEqual({});
  forgetFolders(disk(""));
  expect(await synced()).toEqual({ quessaly: { "01_Lore": "players", "03_Entities": "dm" } });
});

describe("the list of hidden names after a change of folders", () => {
  const stopped = async () => JSON.stringify(await build());

  it("is right again after a Check, when the first Sync was undone", async () => {
    const r = await sync();
    await call(importUndoRoute, { id: r.run.id, undo: true });
    choose({ ...USUAL_FOLDERS, "01_Lore": "dm" });
    expect(await stopped()).toMatch(/press Check/);
    // An empty folder says nothing, though no synced note is missing from it.
    const elsewhere = path.join(tmp, "empty");
    fs.mkdirSync(elsewhere);
    await check(request({ root: elsewhere }));
    expect(await stopped()).toMatch(/didn't find.*The Oath\.md.*press Check/);
    expect(await stopped()).toMatch(/may also come from another folder you checked before\./);
    await check();
    expect(await build()).toMatchObject({ ok: true });
    expect(names()).toContain("The Oath");
  });

  it("stays old after a Check of half the vault, or of another one, until the DM says it is all", async () => {
    inVault("01_Lore/Plots/Raid Plan.md", "At dawn.\n");
    const r = await sync();
    await call(importUndoRoute, { id: r.run.id, undo: true });
    fs.writeFileSync(
      disk("quessaly/lore/mine.md"),
      "---\nid: mine\ntitle: Mine\ntype: lore\natlas: { visibility: player }\n---\nSee [[Raid Plan]].\n",
    );
    choose({ ...USUAL_FOLDERS, "01_Lore/Plots": "dm" });
    const half = path.join(tmp, "half");
    fs.mkdirSync(path.join(half, "01_Lore"), { recursive: true });
    fs.copyFileSync(path.join(vault, OATH), path.join(half, OATH));
    for (let n = 0; n < 2; n++) {
      const c = await check(request({ root: half }));
      expect(c.notWhole).toMatchObject({ stops: true, canSay: true });
      expect(c.notWhole!.why).toContain("01_Lore/Plots/Raid Plan.md");
      // Most of it is missing, so it isn't said to be deleted.
      expect(c.notWhole).not.toHaveProperty("deleted");
      expect(c.notWhole!.why).toMatch(/Is it the right vault folder/);
      expect(await stopped()).toMatch(/Raid Plan\.md.*This is my whole vault.*press Check/);
    }
    // The whole one: the stop ends, and the link is refused.
    expect((await check()).notWhole).toBeUndefined();
    expect(await stopped()).not.toMatch(/press Check/);
    expect(await build()).toMatchObject({ ok: false });
    // One that is really gone: its name stays hidden until the DM says so, and nobody is stuck.
    fs.rmSync(path.join(vault, "01_Lore/Plots/Raid Plan.md"));
    choose({ ...USUAL_FOLDERS, "01_Lore/Plots": "skip" });
    expect((await check()).notWhole).toMatchObject({ stops: true });
    expect(names()).toContain("Raid Plan");
    expect((await check(request({ whole: true }))).notWhole).toBeUndefined();
    expect(names()).not.toContain("Raid Plan");
    expect(await build()).toMatchObject({ ok: true });
  });

  it("asks once when there is a list and nothing remembers the vault", async () => {
    await sync();
    fs.rmSync(path.join(root, VAULT_MEMORY_FILE));
    choose({ ...USUAL_FOLDERS, "01_Lore": "dm" });
    for (let n = 0; n < 2; n++)
      expect((await check()).notWhole).toMatchObject({ stops: true, canSay: true });
    expect((await check(request({ whole: true }))).notWhole).toBeUndefined();
    choose(USUAL_FOLDERS);
    expect((await check()).notWhole).toBeUndefined();
    expect(await build()).toMatchObject({ ok: true });
  });

  it("is right again after a Check, and after a Sync, when every synced folder has another name", async () => {
    fs.rmSync(path.join(vault, "03_Entities"), { recursive: true });
    await sync();
    move("01_Lore", "Lore");
    choose({ Lore: "players" });
    expect(await stopped()).toMatch(/press Check/);
    await check();
    expect(await build()).toMatchObject({ ok: true });
    choose({ Lore: "dm" });
    await sync();
    expect(await build()).toMatchObject({ ok: true });
  });

  it("names the file that can't be opened, while that is why", async () => {
    await sync();
    choose({ ...USUAL_FOLDERS, "03_Entities": "players" });
    const real = fs.readFileSync;
    const spy = vi.spyOn(fs, "readFileSync").mockImplementation(((p: string, ...rest: []) => {
      if (String(p).endsWith("Pip.md") && String(p).startsWith(vault)) throw new Error("EACCES");
      return real(p, ...rest);
    }) as typeof fs.readFileSync);
    await check();
    spy.mockRestore();
    expect(await stopped()).toMatch(/couldn't open 03_Entities\/Pip\.md/);
    await check();
    expect(await build()).toMatchObject({ ok: true });
  });
});

describe("the list of hidden names", () => {
  const ZOR = "03_Entities/Zorvane.md";
  const opened = { ...USUAL_FOLDERS, "03_Entities": "players" };
  beforeEach(async () => {
    inVault(ZOR, "x\n");
    await sync((l) => l.id !== "zorvane");
    edit(OATH_FILE, "Sworn at the ford.", "Sworn at the ford by [[Zorvane]].");
    expect(await build()).toMatchObject({ ok: false });
  });

  it("stops the build when it was made with other choices than the world has", async () => {
    choose(opened);
    await check();
    expect(names()).not.toContain("Zorvane");
    choose(USUAL_FOLDERS);
    const r = await build();
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toMatch(/Open Sync and press Check/);
    expect(() => deriveSecretsFromVault(path.join(root, "atlas.config.json"))).toThrow(/press Check/); // prettier-ignore
    await check();
    // The choices are the ones it was made with, and the link is still refused.
    const after = await build();
    expect(after).toMatchObject({ ok: false });
    expect(JSON.stringify(after)).not.toMatch(/press Check/);
  });

  it("isn't made shorter by a choice that can't be saved, while the atlas is public", async () => {
    setHosting("public");
    await check(request({ sees: opened }));
    expect(names()).toContain("Zorvane");
  });

  it("isn't taken as checked by a look in another folder", async () => {
    choose(opened);
    await check();
    choose(USUAL_FOLDERS);
    const elsewhere = path.join(tmp, "empty");
    fs.mkdirSync(elsewhere);
    await check({ ...request(), vault: { root: elsewhere, folders: [], ignore: [] } });
    expect(JSON.stringify(await build())).toMatch(/press Check/);
  });

  it("keeps the new names of a note that waits, though its folder is for players", async () => {
    edit(OATH_FILE, " by [[Zorvane]]", "");
    edit(PIP_FILE, "sells rope", "sells rope and lies");
    fs.rmSync(path.join(vault, PIP));
    inVault("01_Lore/Pip.md", "---\naliases: [Rope Traitor]\n---\nPip sells rope.\n");
    inVault("01_Lore/Bel.md", "Sworn at the ford by [[Rope Traitor]].\n");
    const { lines } = await check();
    expect(lines.find((l) => l.id === "pip")).toMatchObject({ hold: "secrecy-increase", ticked: false }); // prettier-ignore
    expect(lines.find((l) => l.id === "bel")!.hiddenLinks).toEqual(["Rope Traitor"]);
    expect(names()).toContain("Rope Traitor");
    await sync();
    expect(await shipped()).not.toMatch(/Rope Traitor/);
  });
});

describe("another note with the name of one that isn't read any more", () => {
  const OTHER = "02_Regions/The Oath.md";
  beforeEach(async () => {
    await sync();
    edit(OATH_FILE, "Sworn at the ford.", "Sworn at the ford. Mine.");
    choose({ ...USUAL_FOLDERS, "01_Lore": "skip" });
  });

  it.each([OTHER, "03_Entities/The Oath.md"])("never replaces it by itself, as %s", async (at) => {
    inVault(at, "Other.\n");
    const lines = (await check()).lines.filter((l) => l.id === "the-oath");
    const [other, hide] = [at, OATH].map((from) => lines.find((l) => l.from === from)!);
    expect(other).toMatchObject({ ticked: false, localEdits: true, takesPlaceOf: OATH });
    expect(words(other)).toContain(`came from ${OATH}`);
    expect(hide).toMatchObject({ hideOnly: "not-read", ticked: true, visibility: "dm" });
    const both = { ...request(), picks: [other, hide].map(({ key, stamp }) => ({ key, stamp })) };
    expect(await importRoute.handle({ root, body: both } as never)).toMatchObject({ status: 400 });
    await sync();
    expect(read(OATH_FILE)).toContain("Mine.");
    expect(await shipped()).not.toMatch(/Sworn at|Other\./);
  });

  it("waits too when that one is under Never read", async () => {
    choose(USUAL_FOLDERS);
    inVault(OTHER, "Other.\n");
    const { lines } = await check(request({ ignore: ["01_Lore"] }));
    expect(lines.find((l) => l.from === OTHER)).toMatchObject({ hold: "same-id", ticked: false, localEdits: true }); // prettier-ignore
  });

  it("is still that note when the file itself moved, edits and all", async () => {
    move(OATH, OTHER);
    inVault(OTHER, "Sworn twice.\n");
    const lines = (await check()).lines.filter((l) => l.id === "the-oath");
    expect(lines).toMatchObject([{ what: "rename", hold: "local-edits", ticked: false }]);
  });

  it("can take its place when the DM ticks it, and is that note from then on", async () => {
    inVault(OTHER, "Other.\n");
    await sync((l) => l.from === OTHER);
    expect(read(OATH_FILE)).toContain("Other.");
    expect((await check()).lines).toEqual([]);
  });

  it.each(["dm", "players"])(
    "keeps that place when the first folder is on %s later",
    async (sees) => {
      inVault(OTHER, "Other.\n");
      const r = await sync((l) => l.from === OTHER);
      choose({ ...USUAL_FOLDERS, "01_Lore": sees });
      const lines = (await check()).lines.filter((l) => l.id === "the-oath");
      expect(lines).toMatchObject([{ from: OATH, ticked: false }]);
      expect(lines[0].hold).toBe(sees === "dm" ? "vault-more-secret" : "same-id");
      await sync().catch(() => undefined);
      expect(await shipped()).toContain("Other.");
      // Undo knows the first one again.
      await call(importUndoRoute, { id: r.run.id, undo: true });
      choose({ ...USUAL_FOLDERS, "01_Lore": "skip" });
      expect(await lineOf("the-oath")).toMatchObject({ takesPlaceOf: OATH, from: OTHER });
    },
  );
});

describe("a note moved from a DM folder to one for players", () => {
  const KNOWN = "01_Lore/Pip.md";

  it("goes to players by itself, with its text, when nobody chose for it in the atlas", async () => {
    inVault(PIP, "Pip sells rope. %%VEIL-steals it.%%\n");
    await sync();
    expect(await shipped()).not.toMatch(/sells rope/);
    move(PIP, KNOWN);
    const l = await lineOf("pip");
    expect(l).toMatchObject({ what: "rename", ticked: true, visibility: "player", was: "dm" });
    expect(words(l)).toContain("Its folder is for players now");
    await sync();
    const site = await shipped();
    expect(site).toContain("Pip sells rope");
    expect(site).not.toContain("VEIL");
    expect((await check()).lines).toEqual([]);
  });

  it("takes the names of hidden notes out of its text on the way", async () => {
    inVault("03_Entities/The Red Hand.md", "x\n");
    inVault("10_DMNotesAndSecrets/The Drowned Bargain.md", "x\n");
    inVault(PIP, "Pip knows [[The Drowned Bargain]] and [[The Red Hand]].\n");
    await sync();
    expect(read(PIP_FILE)).toContain("Drowned Bargain");
    move(PIP, KNOWN);
    expect(await lineOf("pip")).toMatchObject({ what: "rename", ticked: true });
    await sync();
    expect(read(PIP_FILE)).not.toContain("Drowned Bargain");
    const site = await shipped();
    expect(site).toContain("Pip knows");
    expect(site).not.toMatch(/Drowned Bargain|Red Hand/);
  });

  /** It stays hidden, unticked, and a line says so. */
  async function staysHidden() {
    const l = await lineOf("pip");
    expect(l).toMatchObject({ hold: "secrecy-increase", ticked: false, was: "dm" });
    expect(words(l)).toContain("The atlas keeps this from players");
    await sync((x) => x.ticked || x.id === "the-oath").catch(() => undefined);
    expect(read(PIP_FILE)).toMatch(/visibility: dm/);
  }

  it("stays hidden when the DM chose DM only as it came in, even after its text changed there", async () => {
    // In a folder for players first, where the DM kept it back.
    inVault(KNOWN, "Pip sells rope.\n");
    fs.rmSync(path.join(vault, PIP));
    const req = { ...request(), choices: { [KNOWN]: { visibility: "dm" } } };
    await sync(undefined, req);
    move(KNOWN, PIP);
    inVault(PIP, "Pip sells twine.\n");
    await sync();
    expect(read(PIP_FILE)).toContain("twine");
    move(PIP, KNOWN);
    await staysHidden();
  });

  it("stays hidden when the DM hid it in the atlas, and isn't asked about each time", async () => {
    move(PIP, KNOWN);
    await sync();
    edit(PIP_FILE, "visibility: player", "visibility: dm");
    expect((await check()).lines).toEqual([]);
    inVault(KNOWN, "Pip sells twine.\n");
    expect(await lineOf("pip")).toMatchObject({ visibility: "dm" });
  });

  it("stays hidden when it was edited in the atlas", async () => {
    await sync();
    edit(PIP_FILE, "sells rope", "sells rope and lies");
    move(PIP, KNOWN);
    await staysHidden();
  });

  it("stays hidden when it has settings of its own in the atlas", async () => {
    await sync();
    edit(WORLD, /^notes:\n/m, "notes:\n  pip: { visibility: { main: dm }, basedOn: dm }\n");
    move(PIP, KNOWN);
    await staysHidden();
  });

  it("stays hidden when nothing remembers who chose that, also on another computer", async () => {
    await sync();
    edit(PIP_FILE, /^ +gave: .*\n/m, "");
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });
    move(PIP, KNOWN);
    await staysHidden();
  });

  it("stays hidden when the note says so itself", async () => {
    await sync();
    move(PIP, KNOWN);
    inVault(KNOWN, "---\natlas: { visibility: dm }\n---\nPip sells rope.\n");
    expect(await lineOf("pip")).toMatchObject({ visibility: "dm" });
  });

  it("follows on another computer too, from what the note remembers", async () => {
    await sync();
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });
    move(PIP, KNOWN);
    expect(await lineOf("pip")).toMatchObject({ ticked: true, visibility: "player" });
  });

  it("never goes to players by the command, which stops", async () => {
    await sync();
    move(PIP, KNOWN);
    const run = (...more: string[]) =>
      runSyncCli(parseSyncArgs(["--write", vault, "--repo", root, "--world", "quessaly", ...more]));
    await expect(run("--skip-held")).rejects.toThrow(/Nothing was saved/);
    expect(read(PIP_FILE)).toMatch(/visibility: dm/);
    // Left out in the panel: then it isn't in the way of the rest.
    await untick(await lineOf("pip"));
    expect(await run()).toContain("Nothing to write");
    expect(read(PIP_FILE)).toMatch(/visibility: dm/);
  });
});

describe("a note that only loses its players", () => {
  beforeEach(async () => {
    await sync();
    edit(OATH_FILE, "Sworn at the ford.", "Sworn at the ford. Mine.");
  });

  it.each([
    ["moved to a DM folder", () => move(OATH, "03_Entities/The Oath.md")],
    ["moved to a folder that isn't read", () => move(OATH, "10_DMNotesAndSecrets/The Oath.md")],
    ["deleted", () => fs.rmSync(path.join(vault, OATH))],
    ["in a folder that isn't read any more", () => choose({ ...USUAL_FOLDERS, "01_Lore": "skip" })],
  ])("keeps what was edited in the atlas when it is %s", async (_, act) => {
    const before = read(OATH_FILE);
    act();
    const l = await lineOf("the-oath");
    expect(l).toMatchObject({ ticked: true, visibility: "dm", was: "player" });
    expect(l!.hideOnly).toBeDefined();
    const r = await sync();
    expect(r).toMatchObject({ hidden: 1, updated: 0, removed: 0 });
    expect(read(OATH_FILE)).toContain("Mine.");
    expect(await shipped()).not.toMatch(/The Oath|Sworn at/);
    // One step back.
    await call(importUndoRoute, { id: r.run.id, undo: true });
    expect(read(OATH_FILE)).toBe(before);
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true, visibility: "dm" });
  });

  it("still counts as edited, so the vault's next text doesn't replace it", async () => {
    move(OATH, "03_Entities/The Oath.md");
    await sync();
    expect((await check()).lines).toEqual([]);
    inVault("03_Entities/The Oath.md", "Another oath.\n");
    expect(await lineOf("the-oath")).toMatchObject({ hold: "local-edits", ticked: false });
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });
    expect(await lineOf("the-oath")).toMatchObject({ hold: "local-edits", ticked: false });
  });
});

it("hides a note moved to a DM folder whose new text can't come in", async () => {
  await sync();
  for (const text of ["---\ntitle: [\n---\nx\n", "Sworn.\n\n%% never closed\n"]) {
    fs.rmSync(path.join(vault, "01_Lore"), { recursive: true, force: true });
    inVault("03_Entities/The Oath.md", text);
    choose({ ...USUAL_FOLDERS });
    const l = await lineOf("the-oath");
    // Unreadable, and under another path: Sync only knows it is gone from where it was.
    expect(l).toMatchObject({ was: "player", ticked: true });
  }
  inVault(OATH, "---\ntitle: [\n---\nx\n");
  fs.rmSync(path.join(vault, "03_Entities/The Oath.md"));
  // In a folder for players a typo says nothing about who may see it.
  expect(await lineOf("the-oath")).toMatchObject({ hold: "unreadable", ticked: false });
  choose({ ...USUAL_FOLDERS, "01_Lore": "dm" });
  expect(await lineOf("the-oath")).toMatchObject({ hideOnly: "unreadable", ticked: true });
  await sync();
  expect(read(OATH_FILE)).toMatch(/visibility: dm/);
});

it("holds a gone note with settings of its own, which the archive would leave behind", async () => {
  await sync();
  edit(WORLD, /^notes:\n/m, "notes:\n  the-oath: { visibility: rumor, basedOn: player }\n");
  fs.rmSync(path.join(vault, OATH));
  expect(await lineOf("the-oath")).toMatchObject({ goneWhy: "settings", hideOnly: "settings", ticked: false }); // prettier-ignore
  await sync((l) => l.id === "the-oath");
  expect(await shipped()).not.toMatch(/The Oath|Sworn at/);
  expect(await lineOf("the-oath")).toMatchObject({ goneWhy: "settings", canTick: false });
});

describe("a line the DM unticked", () => {
  it("stays unticked until the note changes, under another name too", async () => {
    await untick(await lineOf("the-oath"));
    expect(await lineOf("the-oath")).toMatchObject({ ticked: false, leftOut: true });
    await sync();
    expect(fs.existsSync(disk(OATH_FILE))).toBe(false);
    move(OATH, "02_Regions/The Old Oath.md");
    expect(await lineOf("the-old-oath")).toMatchObject({ ticked: false, leftOut: true });
    inVault("02_Regions/The Old Oath.md", "Sworn twice.\n");
    expect(await lineOf("the-old-oath")).toMatchObject({ ticked: true });
  });

  it("doesn't come to players when its folder is for players later", async () => {
    await untick(await lineOf("pip"));
    choose({ ...USUAL_FOLDERS, "03_Entities": "players" });
    expect(await lineOf("pip")).toMatchObject({ visibility: "player", ticked: false });
  });

  it("is ticked again when the vault hides the note, and says so when even that was unticked", async () => {
    await sync();
    inVault(OATH, "Sworn twice.\n");
    await untick(await lineOf("the-oath"));
    expect(await lineOf("the-oath")).toMatchObject({ ticked: false });
    choose({ ...USUAL_FOLDERS, "01_Lore": "dm" });
    const hides = await lineOf("the-oath");
    expect(hides).toMatchObject({ ticked: true, visibility: "dm" });
    await untick(hides);
    const left = await lineOf("the-oath");
    expect(left).toMatchObject({ ticked: false, leftOut: true });
    expect(words(left)).toContain("players still have it");
  });

  it("can be ticked again, and unticking after the check doesn't make the list old", async () => {
    const { lines } = await check();
    const [oath, pip] = ["the-oath", "pip"].map((id) => lines.find((l) => l.id === id)!);
    await untick(oath);
    await call(importRoute, { ...request(), picks: [{ key: pip.key, stamp: pip.stamp }] });
    await call(importTicksRoute, { world: "quessaly", on: [oath.mark], off: [] });
    expect(await lineOf("the-oath")).toMatchObject({ ticked: true });
  });

  it("stops the check when what was unticked can't be read", async () => {
    await untick(await lineOf("the-oath"));
    fs.writeFileSync(path.join(root, LEFT_OUT_FILE), "{");
    const reply = await importCheckRoute.handle({ root, body: request() } as never);
    expect(reply).toMatchObject({ status: 409 });
    expect(JSON.stringify(reply)).toContain("can't be read");
  });
});

describe("what players see that points at a note they lose", () => {
  const tie = "relationships:\n    - { entity: the-oath, type: keeps, visibility: player }";
  const CASES: [string, RegExp, () => void][] = [
    [
      "a tie",
      /The note "Bel" has a tie to it\. Make that tie DM only/,
      () => {
        inVault("01_Lore/Bel.md", "x\n");
      },
    ],
    [
      "an area",
      /The area "Saltmeadow" on Quessaly opens it/,
      () => edit(WORLD, "entityId: saltmeadow", "entityId: the-oath"),
    ],
    [
      "a route stop",
      /The route "Gull Road" on Quessaly stops at it/,
      () => edit(WORLD, "[320, 140]]", "{ entityId: the-oath }]"),
    ],
  ];

  it.each(CASES)(
    "is named before the Sync, because %s stops the publish",
    async (what, say, act) => {
      act();
      await sync();
      // The second campaign shows only the notes it names.
      edit(
        WORLD,
        /^notes:\n/m,
        "notes:\n  the-oath: { visibility: { main: player, sandbox: player }, basedOn: player }\n",
      );
      if (what === "a tie") edit("quessaly/lore/bel.md", "atlas:\n", `atlas:\n  ${tie}\n`);
      expect(await build()).toMatchObject({ ok: true });
      move(OATH, "03_Entities/The Oath.md");
      const l = await lineOf("the-oath");
      expect(l!.stopsPublish).toHaveLength(1);
      expect(words(l)).toMatch(say);
      // The publish check isn't any weaker for it.
      await sync((x) => x.id === "the-oath");
      expect(await build()).toMatchObject({ ok: false });
    },
  );

  it("isn't mentioned when players don't see it either", async () => {
    inVault("01_Lore/Bel.md", "x\n");
    await sync();
    edit("quessaly/lore/bel.md", "atlas:\n", `atlas:\n  ${tie.replace("visibility: player", "visibility: dm")}\n`); // prettier-ignore
    move(OATH, "03_Entities/The Oath.md");
    expect((await lineOf("the-oath"))!.stopsPublish).toBeUndefined();
    await sync((x) => x.id === "the-oath");
    expect(await build()).toMatchObject({ ok: true });
  });
});
