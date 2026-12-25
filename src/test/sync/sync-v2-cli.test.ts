// @vitest-environment node
/** `npm run atlas:sync` on schema v2 content (R-73): an invented vault, the test world as the live content. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSyncArgs, runSyncCli } from "../../../scripts/atlas-sync";
import { lastRun, undoImport } from "../../../scripts/atlas/editor-routes/importRuns";
import { runScript } from "../helpers/runScript";
import { chooseFolders } from "../helpers/vaultFolders";

const REPO = process.cwd();
let tmp: string;
let root: string;
let vault: string;

const at = (rel: string) => path.join(root, "content", rel);
const inVault = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};
const setHosting = (hosting: string, file = "atlas.config.json") => {
  const next = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  fs.writeFileSync(
    path.join(root, file),
    JSON.stringify({ ...next, contentRoot: "content", hosting }),
  );
};
const snapshot = (dir: string) =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => path.join(d.parentPath, d.name))
      .map((f) => [f, fs.readFileSync(f).toString("base64")]),
  );
const run = (mode: "--dry-run" | "--write", ...more: string[]) =>
  runSyncCli(parseSyncArgs([mode, vault, "--repo", root, "--world", "quessaly", ...more]));

const PIP = "03_Entities/People/Pip Sorrel.md";
const PIP_FILE = "quessaly/npcs/pip-sorrel.md";
const TIDES = "01_Lore/The Quiet Tides.md";
const TIDES_FILE = "quessaly/lore/the-quiet-tides.md";

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-v2-cli-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.cpSync(path.join(REPO, "content-next"), at(""), { recursive: true });
  chooseFolders(at(""));
  setHosting("private");
  inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nSells rope by the ell.\n");
  inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nThey come in twice.\n");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("atlas:sync on v2 content", () => {
  it("shows the plan and writes nothing with --dry-run", async () => {
    const before = snapshot(tmp);
    const text = await run("--dry-run");
    expect(text).toContain("Nothing written");
    expect(text).toContain(`${PIP} -> ${PIP_FILE} (npc, DM only)`);
    expect(text).toContain(`${TIDES} -> ${TIDES_FILE} (lore, Players)`);
    expect(snapshot(tmp)).toEqual(before);
  });

  it("writes what the panel would tick, leaves the vault alone, and the editor can undo it", async () => {
    const [content, lore] = [snapshot(at("")), snapshot(vault)];
    expect(await run("--write")).toContain("Done: 2 new.");
    expect(fs.readFileSync(at(PIP_FILE), "utf8")).toContain("Sells rope");
    expect(snapshot(vault)).toEqual(lore);
    expect(await run("--write")).toContain("Nothing to write");
    await undoImport(root, lastRun(root)!.id, true);
    expect(snapshot(at(""))).toEqual(content);
  });

  it("refuses to write while the atlas is public, and still shows the plan", async () => {
    setHosting("public");
    const before = snapshot(tmp);
    await expect(run("--write")).rejects.toThrow(/Sync is off/);
    expect(await run("--dry-run")).toContain("New (2)");
    expect(snapshot(tmp)).toEqual(before);
  });

  it("never overwrites a note edited on both sides", async () => {
    await run("--write");
    fs.appendFileSync(at(PIP_FILE), "Mine.\n");
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\n---\nTheirs.\n");
    inVault(TIDES, "---\ntitle: The Quiet Tides\n---\nThey come in once.\n");
    const before = snapshot(root);
    await expect(run("--write")).rejects.toThrow(/Nothing was saved: 1 note.*--skip-held/s);
    expect(snapshot(root)).toEqual(before);
    expect(await run("--write", "--skip-held")).toContain("Done: 1 changed.");
    expect(fs.readFileSync(at(PIP_FILE), "utf8")).toContain("Mine.");
    expect(fs.readFileSync(at(TIDES_FILE), "utf8")).toContain("once");
  });

  it("never shows players a note they don't get, not even with --skip-held", async () => {
    await run("--write");
    inVault(PIP, "---\ntitle: Pip Sorrel\ntags: [npc]\natlas:\n  visibility: player\n---\nHi.\n");
    const before = snapshot(root);
    await expect(run("--write", "--skip-held")).rejects.toThrow(/shows it to players/);
    expect(snapshot(root)).toEqual(before);
  });

  it("names a note gone from the vault and leaves it where it is", async () => {
    await run("--write");
    fs.rmSync(path.join(vault, PIP));
    expect(await run("--write")).toMatch(/Gone from your vault.*Pip Sorrel.*Nothing to write/s);
    expect(fs.existsSync(at(PIP_FILE))).toBe(true);
  });

  it("reads only the folders and skips the globs it is given", async () => {
    expect(await run("--dry-run", "--folder", "01_Lore")).not.toContain("Pip Sorrel");
    expect(await run("--dry-run", "--ignore", "**/Pip*")).not.toContain("Pip Sorrel");
    expect(await run("--dry-run", "--folder", "../repo/content")).toContain("0 unchanged");
  });

  it("wants a world it knows and a real vault", async () => {
    const cli = (...args: string[]) => runSyncCli(parseSyncArgs(["--repo", root, ...args]));
    await expect(cli("--dry-run", vault, "--world", "nowhere")).rejects.toThrow(
      'no world "nowhere"',
    );
    const lost = path.join(tmp, "lost");
    await expect(cli("--write", lost, "--world", "quessaly")).rejects.toThrow(
      "no folder at that path",
    );
  });

  it("says what is wrong with exit code 1, and what it would do with 0", () => {
    const cli = (...args: string[]) =>
      runScript("scripts/atlas-sync.ts", ["--repo", root, ...args]);
    const none = cli("--dry-run", vault);
    expect(none).toMatchObject({ status: 1 });
    expect(none.stderr).toMatch(/Which world\?.*quessaly/);
    const plan = cli("--dry-run", vault, "--world", "quessaly");
    expect(plan).toMatchObject({ status: 0 });
    expect(plan.stdout).toContain("New (2)");
  });

  it("refuses to write through a link out of the content folder", async () => {
    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside);
    fs.rmSync(at("quessaly/npcs"), { recursive: true, force: true });
    fs.symlinkSync(outside, at("quessaly/npcs"), "junction");
    await expect(run("--write")).rejects.toThrow(/link/);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.existsSync(at(TIDES_FILE))).toBe(false);
  });
});
