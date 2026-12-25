// @vitest-environment node
/**
 * R-81: GitHub builds the site from what git holds, without this computer's
 * list of the vault's DM-only names. An invented vault is synced into a copy of
 * the test world; only what git takes goes to a clean folder, which is built
 * strictly and searched, every file of it, for those names.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuild } from "../../../scripts/build-atlas";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { explainBuild } from "../../../scripts/atlas/editor-publish/explain";
import { planImport, planWrites } from "../../../scripts/atlas/editor-routes/importPlan";
import { applyImport, undoImport } from "../../../scripts/atlas/editor-routes/importRuns";
import { runSyncV2 } from "../../../scripts/atlas/syncV2Cli";
import { isOverwrite } from "@/editor/panels/importWords";
import { hashContent } from "@/atlas/save/localFsSave";
import type { ImportLine, ImportRequest } from "@/atlas/sync/importLine";
import { chooseFolders } from "../helpers/vaultFolders";

const REPO = path.resolve(__dirname, "../../..");
const PLOT = "10_DMNotesAndSecrets/Eel Bargain.md";
const FERRY = "01_Lore/The Night Ferry.md";
const FERRY_FILE = "content-next/quessaly/lore/the-night-ferry.md";
const PLAN = "01_Lore/Quiet Plan.md";
const PLAN_FILE = "content-next/quessaly/lore/quiet-plan.md";
/** Every name of the hidden note, and the words of links to it. */
const NAMES = /eel bargain|drowned pact|nine reeds|ten herons|10_DMNotes|the deal|sly words/i;

let tmp: string;
let root: string;
let vault: string;
const request = (): ImportRequest => ({
  world: "quessaly",
  vault: { root: vault, folders: [], ignore: [] },
});
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const write = (rel: string, text: string) => fs.writeFileSync(path.join(root, rel), text);

function inVault(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
}
const ferry = (body: string) => inVault(FERRY, `${body}\n`);
const hidden = () =>
  inVault(PLOT, "---\ntitle: The Drowned Pact\naliases: [Nine Reeds]\n---\nAll of it.\n");

const lines = async (req = request()) => (await planImport(root, req)).check.lines;
const lineOf = async (key: string) => (await lines()).find((l) => l.key === key);
async function sync(pick: (l: ImportLine) => boolean = (l) => l.ticked, req = request()) {
  const writes = await planWrites(root, req, (await lines(req)).filter(pick));
  return applyImport(root, writes, { world: "quessaly", kind: req.vault ? "sync" : "paste" });
}

/** The names in a text, not the whole text when there is one: it has pictures. */
const namesIn = (text: string) => text.match(new RegExp(NAMES, "gi")) ?? [];

/** What `git add` takes, as a clone of the pushed repository has it. */
function cloned(): string {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  const dir = fs.mkdtempSync(path.join(tmp, "github-"));
  git("add", "--all");
  git("checkout-index", "--all", `--prefix=${dir.replace(/\\/g, "/")}/`);
  expect(fs.existsSync(path.join(root, ".local-atlas/vault-names.json"))).toBe(true);
  expect(fs.existsSync(path.join(dir, ".local-atlas"))).toBe(false);
  return dir;
}
const build = (at: string) => runBuild({ player: true, strict: true }, at);
const filesOf = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name));

/** Builds it on "GitHub" and gives everything players get, file names too. */
async function shippedFromGitHub(): Promise<string> {
  const dir = cloned();
  const r = await build(dir);
  expect(r, r.error).toMatchObject({ ok: true });
  // Beside each store is the list of what must not ship, which stays off the site.
  const files = filesOf(path.join(dir, ".atlas-campaigns")).filter(
    (f) => path.basename(f) !== "must-not-ship.json",
  );
  expect(files.filter((f) => f.endsWith("atlas.json"))).toHaveLength(2);
  return files.map((f) => `${f.slice(dir.length)}\n${fs.readFileSync(f, "utf8")}`).join("\n");
}
const printed: string[] = [];

beforeEach(() => {
  printed.length = 0;
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void printed.push(a.join(" ")));
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vault-github-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.mkdirSync(root);
  fs.mkdirSync(vault);
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  chooseFolders(path.join(root, "content-next"));
  fs.copyFileSync(path.join(REPO, ".gitignore"), path.join(root, ".gitignore"));
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    write(f, JSON.stringify({ ...cfg, hosting: "private" }));
  }
  execFileSync("git", ["-c", "core.autocrlf=false", "init", "-q"], { cwd: root });
  execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: root });
  hidden();
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A copy as Sync wrote it before R-81. */
const asBefore = (copy: string) => copy.replace(/ +linksOut.*\n/, "");

const EVERY_WAY = `---
type: "[[Eel Bargain]]"
atlas:
  summary: Bound by [[Eel Bargain]].
  race: "[[Nine Reeds|sly words]] folk"
  tags: ["[[Eel Bargain]]", boats]
  profile:
    player: { known_for: "[[The Drowned Pact]]" }
    dm: { true_goal: "[[Eel Bargain]]" }
  secrets:
    - { id: s1, password: reed-lamp-tide, teaser: "On [[Eel Bargain]] and boats", reveal: "By [[Eel Bargain]]." }
---
Sworn in [[Eel Bargain]], [[the drowned pact]] and [[Nine-Reeds|the deal]].

![[Eel Bargain]] and ![[Eel Bargain#Terms|sly words]] and [[Eel Bargain#^a1]].

## By [[Eel Bargain.md|the deal]]

[[10_DMNotesAndSecrets/Eel Bargain]], [[10_DMNotesAndSecrets\\Eel Bargain]], [[..\\Eel Bargain|the deal]], [[[Eel Bargain]]]

| a |
| --- |
| [[10_DMNotesAndSecrets\\Eel Bargain\\|sly words]] |

\`[[Eel Bargain]]\` in code. It lands at [[Far Port]].

%% Really [[Eel Bargain]]. %%

:::dm
And [[Nine Reeds]].
:::
`;

describe("a site built from what git holds", () => {
  it("has no name of a DM-only vault note, however a player note links to it", async () => {
    inVault(FERRY, EVERY_WAY);
    inVault(PLAN, "---\natlas: { visibility: dm }\n---\nHe wrote [[Eel Bargain]].\n");
    expect((await lineOf(FERRY))?.hiddenLinks).toContain("Eel Bargain");
    await sync();

    const shipped = await shippedFromGitHub();
    expect(shipped).toContain("Sworn in …, … and ….");
    expect(shipped).toContain("Far Port");
    expect(shipped).toContain("On … and boats");
    expect(namesIn(shipped)).toEqual([]);
    // What only the DM reads still says it, there and in the vault.
    expect(read(FERRY_FILE)).toMatch(/%% Really \[\[Eel Bargain\]\]\. %%/);
    expect(read(FERRY_FILE)).toMatch(/true_goal: .*Eel Bargain/);
    expect(read(FERRY_FILE)).toMatch(/reveal: .*Eel Bargain/);
    expect(read(PLAN_FILE)).toContain("He wrote [[Eel Bargain]].");
    expect(fs.readFileSync(path.join(vault, FERRY), "utf8")).toBe(EVERY_WAY);
  });

  it("gives no name to git, nor a hash one could be guessed from", async () => {
    ferry("Sworn in [[Eel Bargain]].");
    await sync();
    const sha = (s: string) => createHash("sha256").update(s).digest("hex");
    const all = filesOf(cloned())
      .map((f) => fs.readFileSync(f, "latin1"))
      .join("\n");
    expect(namesIn(all)).toEqual([]);
    for (const s of ["Eel Bargain", "eel bargain", "Sworn in [[Eel Bargain]].\n"]) {
      expect(all).not.toContain(sha(s));
    }
  });

  it("says that it can't look for names, without a name", async () => {
    ferry("Sworn in [[Eel Bargain]], it lands at [[Far Port]].");
    await sync();
    await shippedFromGitHub();
    const said = printed.join("\n");
    expect(said).toMatch(/1 link\(s\) to notes that don't exist .* no list of the vault's DM-only/);
    expect(said).not.toMatch(NAMES);
  });

  it("stops for a copy whose links nobody checked, until Sync wrote it again", async () => {
    ferry("Sworn in [[Eel Bargain]].");
    await sync();
    // As Sync wrote it before R-81.
    write(FERRY_FILE, asBefore(read(FERRY_FILE).replace("…", "[[Eel Bargain]]")));
    printed.length = 0;
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
    expect(printed.join("\n")).toContain('entity "the-night-ferry"');
    expect(printed.join("\n")).not.toMatch(NAMES);

    expect(await lineOf(FERRY)).toMatchObject({ what: "update", canTick: true });
    await sync((l) => l.key === FERRY);
    expect(namesIn(await shippedFromGitHub())).toEqual([]);
  });

  it.each([
    ["summary", "  summary: Bound by [[Eel Bargain]].\n"],
    ["tag", '  tags: ["[[Eel Bargain]]"]\n'],
    ["profile", '  profile: { player: { known_for: "[[Eel Bargain]]" } }\n'],
    ["credit", '  credit: "[[Eel Bargain]]"\n'],
  ])("stops for such a copy with the link in its %s", async (_, setting) => {
    ferry("A boat.");
    await sync();
    const checked = read(FERRY_FILE).replace("atlas:\n", `atlas:\n${setting}`);
    expect(checked).toContain("[[Eel Bargain]]");
    write(FERRY_FILE, asBefore(checked));
    printed.length = 0;
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
    expect(printed.join("\n")).not.toMatch(NAMES);
    // Typed into a checked note, only the list tells.
    write(FERRY_FILE, checked);
    expect(await build(root)).toMatchObject({ ok: false, exitCode: 8 });
  });

  it("stops for such a copy that links to a name with a dot, but not to a file", async () => {
    ferry("A boat. ![[deck.pdf#page=2]]");
    await sync();
    const copy = asBefore(read(FERRY_FILE));
    write(FERRY_FILE, copy);
    expect(await build(cloned())).toMatchObject({ ok: true });
    write(FERRY_FILE, copy.replace("A boat.", "Sworn in [[Mr.Vane]]."));
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
    // The line players read of a locked secret counts too.
    const secret = `{ id: s1, password: reed-lamp-tide, teaser: "By [[Mr.Vane]]", reveal: x }`;
    write(FERRY_FILE, copy.replace("atlas:\n", `atlas:\n  secrets: [${secret}]\n`));
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
  });

  it("gets no note whose title links to a DM-only vault note", async () => {
    inVault(FERRY, "---\ntitle: The [[Eel Bargain]] Song\n---\nA boat.\n");
    expect(await lineOf(FERRY)).toMatchObject({
      hold: "wont-build",
      problem: expect.stringContaining('title links to "Eel Bargain"'),
      canTick: false,
      ticked: false,
    });
    // For the DM alone it may come in.
    inVault(
      FERRY,
      "---\ntitle: The [[Eel Bargain]] Song\natlas: { visibility: dm }\n---\nA boat.\n",
    );
    expect(await lineOf(FERRY)).toMatchObject({ canTick: true });
    // Nor is one written here built.
    ferry("A boat.");
    await sync();
    const titled = read(FERRY_FILE).replace(
      /^---\n(title:.*\n)?/,
      '---\ntitle: "The [[Eel Bargain]] Song"\n',
    );
    write(FERRY_FILE, titled);
    expect(await build(root)).toMatchObject({ ok: false, exitCode: 8 });
    write(FERRY_FILE, asBefore(titled));
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
  });

  it("stops for a DM-only copy that was then shown to players", async () => {
    inVault(FERRY, "---\natlas: { visibility: dm }\n---\nSworn in [[Eel Bargain]].\n");
    await sync();
    expect(read(FERRY_FILE)).toContain("[[Eel Bargain]]");
    write(FERRY_FILE, read(FERRY_FILE).replace("visibility: dm", "visibility: player"));
    expect(await build(cloned())).toMatchObject({ ok: false, exitCode: 8 });
    expect(await build(root)).toMatchObject({ ok: false, exitCode: 8 });

    await sync((l) => l.key === FERRY && l.canTick);
    expect(read(FERRY_FILE)).toContain("visibility: player");
    expect(namesIn(await shippedFromGitHub())).toEqual([]);
  });
});

describe("a publish on the computer that syncs", () => {
  it("stops for a link written here to a DM-only vault note", async () => {
    ferry("A boat.");
    await sync();
    write(FERRY_FILE, `${read(FERRY_FILE)}\nSworn in [[Eel Bargain]].\n`);
    const r = await build(root);
    expect(r).toMatchObject({ ok: false, exitCode: 8 });
    const [found, ...more] = explainBuild(readContent(root), 8, r.error!.split("\n"));
    expect(more).toEqual([]);
    expect(found).toMatchObject({
      message: expect.stringContaining('The link to "Eel Bargain" names a note that is DM only'),
      file: FERRY_FILE,
      target: { kind: "note", note: "the-night-ferry" },
    });
  });

  it("stops for such a link in a name on a map, which GitHub would ship", async () => {
    ferry("A boat.");
    await sync();
    const world = "content-next/quessaly/_atlas/world.yaml";
    write(world, read(world).replace("name: Gull Road", 'name: "Road of the [[Eel Bargain]]"'));
    const r = await build(root);
    expect(r).toMatchObject({ ok: false, exitCode: 8 });
    const [found, ...more] = explainBuild(readContent(root), 8, r.error!.split("\n"));
    expect(more).toEqual([]);
    expect(found.message).toMatch(/^The link to "Eel Bargain" names a note .* on the map\.$/);
    // Elsewhere nothing knows the name, but the build says there is a link it can't compare.
    printed.length = 0;
    await build(cloned());
    expect(printed.join("\n")).toMatch(/1 link\(s\) to notes that don't exist/);
  });
});

describe("the next Check", () => {
  /** As on another computer, whose checks never found the DM's note. */
  const neverSaw = () => {
    fs.rmSync(path.join(root, ".local-atlas/vault-memory.json"), { force: true });
    write(
      ".local-atlas/vault-names.json",
      JSON.stringify({ version: 1, worlds: { quessaly: [] } }),
    );
  };

  it("finds nothing new in a note whose copy has a link less", async () => {
    ferry("Sworn in [[Eel Bargain]].");
    await sync();
    expect(await lines()).toEqual([]);
    // Nor on another computer, which has only what git holds.
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });
    expect(await lines()).toEqual([]);
  });

  it("still sees an edit here", async () => {
    ferry("Sworn in [[Eel Bargain]].");
    await sync();
    write(FERRY_FILE, read(FERRY_FILE).replace("Sworn in", "Sworn, they say, in"));
    expect(await lines()).toEqual([]);
    ferry("Sworn at night in [[Eel Bargain]].");
    expect(await lineOf(FERRY)).toMatchObject({ hold: "local-edits", ticked: false });
  });

  it("takes the name out when the note is made DM only later, and back when it isn't", async () => {
    const isle = "01_Lore/Heron Isle.md";
    inVault(isle, "An isle.\n");
    ferry("It lands at [[Heron Isle]].");
    await sync((l) => l.key === FERRY);
    expect(read(FERRY_FILE)).toContain("[[Heron Isle]]");

    inVault(isle, "---\natlas: { visibility: dm }\n---\nAn isle.\n");
    expect(await build(root)).toMatchObject({ ok: true }); // The list isn't new yet.
    expect(await lineOf(FERRY)).toMatchObject({ what: "update", hiddenLinks: ["Heron Isle"] });
    await sync((l) => l.key === FERRY);
    expect(read(FERRY_FILE)).toContain("lands at ….");

    inVault(isle, "---\natlas: { visibility: player }\n---\nAn isle.\n");
    expect(await lineOf(FERRY)).toMatchObject({ what: "update", ticked: true });
    await sync();
    expect(read(FERRY_FILE)).toContain("[[Heron Isle]]");
    expect(await shippedFromGitHub()).toContain('data-entity-id=\\"heron-isle\\"');
  });

  it("keeps a link to a DM note that comes in too, and takes it out when it doesn't", async () => {
    inVault(PLAN, "---\natlas: { visibility: dm }\n---\nAll of it.\n");
    ferry("As in the [[Quiet Plan]].");
    await sync((l) => l.key === FERRY);
    expect(read(FERRY_FILE)).toContain("As in the ….");
    await sync((l) => l.key === PLAN);
    expect(await lineOf(FERRY)).toMatchObject({ what: "update", ticked: true });
    await sync();
    expect(read(FERRY_FILE)).toContain("[[Quiet Plan]]");
    expect(await lines()).toEqual([]);
    expect(await shippedFromGitHub()).not.toMatch(/quiet[- ]plan/i);
  });

  it("asks first when the DM note is missing, as in a half-downloaded vault", async () => {
    ferry("Sworn in [[Eel Bargain]].");
    await sync();
    fs.rmSync(path.join(vault, PLOT));
    // This computer remembers that the note was there: its name stays hidden, with nothing to ask.
    expect(await lineOf(FERRY)).toBeUndefined();
    neverSaw();
    const line = await lineOf(FERRY);
    expect(line).toMatchObject({
      hold: "names-missing",
      lostNames: ["Eel Bargain"],
      ticked: false,
      canTick: true,
    });
    await expect(
      runSyncV2({ repoRoot: root, vaultRoot: vault, worldId: "quessaly", mode: "write" } as never),
    ).rejects.toThrow(/Players would read "Eel Bargain"/);
    expect(namesIn(await shippedFromGitHub())).toEqual([]);
    // Held for an edit here too, it isn't one of those "Tick them all" takes along.
    const copy = read(FERRY_FILE);
    write(FERRY_FILE, copy.replace("Sworn in", "Sworn, they say, in"));
    const edited = (await lineOf(FERRY))!;
    expect(edited).toMatchObject({ hold: "local-edits", lostNames: ["Eel Bargain"] });
    expect(isOverwrite(edited)).toBe(false);
    write(FERRY_FILE, copy);
    // It is there again: nothing to do.
    hidden();
    expect(await lines()).toEqual([]);
  });

  it("asks first for a missing DM note with a dot in its name too", async () => {
    const vane = "10_DMNotesAndSecrets/Mr.Vane.md";
    inVault(vane, "All of it.\n");
    ferry("Sworn in [[Mr.Vane]].");
    await sync();
    expect(read(FERRY_FILE)).toContain("Sworn in ….");
    fs.rmSync(path.join(vault, vane));
    neverSaw();
    expect(await lineOf(FERRY)).toMatchObject({
      hold: "names-missing",
      lostNames: ["Mr.Vane"],
      ticked: false,
    });
  });

  it.each(["A boat.", "Sworn in [[Eel Bargain]]."])(
    "follows a renamed note whose copy nobody checked: %s",
    async (body) => {
      ferry(body);
      await sync();
      // Before R-81 the hash was of the whole vault text.
      const whole = await hashContent(`${body}\n`);
      const copy = asBefore(read(FERRY_FILE).replace("…", "[[Eel Bargain]]"));
      write(FERRY_FILE, copy.replace(/( +hash: ).*/, `$1${whole}`));
      const mapFile = path.join(root, ".local-atlas/sync-map.json");
      fs.rmSync(mapFile, { force: true });

      expect(await lineOf(FERRY)).toMatchObject({ what: "update", id: "the-night-ferry" });
      const dawn = "01_Lore/The Dawn Ferry.md";
      fs.renameSync(path.join(vault, FERRY), path.join(vault, dawn));
      const found = await lines();
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ key: dawn, what: "rename", id: "the-night-ferry" });
      await sync((l) => l.canTick);
      expect(await lines()).toEqual([]);
      expect(namesIn(await shippedFromGitHub())).toEqual([]);
    },
  );

  it("brings nothing up for a new link to a note not made yet, but in such a note", async () => {
    ferry("A boat.");
    await sync();
    ferry("A boat to [[Far Port]].");
    expect((await lineOf(FERRY))?.hold).toBeUndefined();
    await sync();
    ferry("A boat to [[Far Port]], sworn in [[Eel Bargain]].");
    await sync();
    ferry("The boat to [[Far Port]], sworn in [[Eel Bargain]].");
    expect((await lineOf(FERRY))?.hold).toBeUndefined();
    await sync();
    ferry("The boat to [[Near Port]], sworn in [[Eel Bargain]].");
    expect(await lineOf(FERRY)).toMatchObject({ lostNames: ["Near Port"], ticked: false });
  });
});

it("undo puts back the text from before, and a publish stops for its link", async () => {
  ferry("Sworn in [[Eel Bargain]].");
  await sync();
  const old = asBefore(read(FERRY_FILE).replace("…", "[[Eel Bargain]]"));
  write(FERRY_FILE, old);
  const run = await sync((l) => l.key === FERRY && l.canTick);
  expect(read(FERRY_FILE)).toContain("Sworn in ….");
  await undoImport(root, run.id, true);
  expect(read(FERRY_FILE)).toBe(old);
  expect(await build(root)).toMatchObject({ ok: false, exitCode: 8 });
  await undoImport(root, run.id, false);
  expect(namesIn(await shippedFromGitHub())).toEqual([]);
});

it("a pasted note for players loses such a link too", async () => {
  ferry("A boat.");
  await sync();
  const paste = (visibility: string): ImportRequest => ({
    world: "quessaly",
    drafts: [{ key: "a", filename: "Song.md", text: "Of [[Eel Bargain]].\n", visibility }],
  });
  expect((await lines(paste("player")))[0].hiddenLinks).toEqual(["Eel Bargain"]);
  const run = await sync(() => true, paste("player"));
  const file = path.join(root, "content-next/quessaly/lore/song.md");
  expect(fs.readFileSync(file, "utf8")).toContain("Of ….");
  expect(namesIn(await shippedFromGitHub())).toEqual([]);
  await undoImport(root, run.id, true);
  await sync(() => true, paste("dm"));
  expect(fs.readFileSync(file, "utf8")).toContain("Of [[Eel Bargain]].");
});
