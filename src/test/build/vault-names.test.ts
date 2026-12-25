// @vitest-environment node
/**
 * R-79: a hidden name can't reach players through Sync. An invented vault is
 * synced into a copy of the test world, which is then built for players and
 * scanned.
 *
 * - `notes-hidden-file-name-leak`: Obsidian links by file name, so a hidden
 *   note's file name must be redacted and searched for when its title differs.
 * - `safety-vault-dm-link-name`: Sync never writes the vault's DM-only notes;
 *   links to them must be redacted all the same.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quickest } from "@/test/helpers/quickest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuild } from "../../../scripts/build-atlas";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { publishWarnings } from "../../../scripts/atlas/editor-publish/warnings";
import { importCheckRoute } from "../../../scripts/atlas/editor-routes/import";
import { planImport, planWrites } from "../../../scripts/atlas/editor-routes/importPlan";
import { applyImport } from "../../../scripts/atlas/editor-routes/importRuns";
import {
  collectVaultNames,
  namesInRawText,
  saveVaultNames,
  VAULT_NAMES_FILE,
} from "../../../scripts/atlas/vaultNames";
import {
  deriveSecretsFromVault,
  scanArtifactForSecrets,
} from "../../../scripts/check-derived-secrets";
import { vaultNameTargets } from "@/atlas/content/vaultFileName";
import type { ImportLine } from "@/atlas/sync/importLine";
import { vaultFolderRule } from "@/atlas/import/vaultFolders";
import { chooseFolders, USUAL_FOLDERS } from "../helpers/vaultFolders";

/** The usual choices, by the rule Sync reads them with. */
const RULE = vaultFolderRule(USUAL_FOLDERS);
const REPO = path.resolve(__dirname, "../../..");
const ORLO = "03_Entities/People/Old Bram the Traitor.md";
const ORLO_FILE = "content-next/quessaly/npcs/master-orlo.md";
const FERRY = "01_Lore/The Night Ferry.md";
const FERRY_FILE = "content-next/quessaly/lore/the-night-ferry.md";
const PLOT = "10_DMNotesAndSecrets/The Drowned Bargain.md";

let tmp: string;
let root: string;
let vault: string;
const request = () => ({ world: "quessaly", vault: { root: vault, folders: [], ignore: [] } });
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

function inVault(rel: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
}

async function sync(pick: (l: ImportLine) => boolean = (l) => l.canTick) {
  const { check } = await planImport(root, request());
  const writes = await planWrites(root, request(), check.lines.filter(pick));
  await applyImport(root, writes, { world: "quessaly", kind: "sync" });
}

const build = () => runBuild({ player: true, strict: true }, root);
const store = (campaign = "main") => path.join(root, ".atlas-campaigns", campaign, "atlas");
const shipped = (campaign = "main") =>
  ["atlas.json", "search-index.json"]
    .map((f) => fs.readFileSync(path.join(store(campaign), f), "utf8"))
    .join("\n");
const secrets = () => deriveSecretsFromVault(path.join(root, "atlas.config.json"));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vault-names-")));
  root = path.join(tmp, "repo");
  vault = path.join(tmp, "vault");
  fs.mkdirSync(root);
  fs.mkdirSync(vault);
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  chooseFolders(path.join(root, "content-next"));
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
  inVault(ORLO, "---\ntitle: Master Orlo\ntags: [npc]\n---\nHe sold the harbour.\n");
  inVault(PLOT, "---\ntitle: The Drowned Bargain\naliases: [Pact of Nine Eels]\n---\nAll of it.\n");
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("a hidden note's Obsidian file name", () => {
  beforeEach(() =>
    inVault(FERRY, "Rowed by [[Old Bram the Traitor]] and [[old-bram-the-traitor|a friend]].\n"),
  );

  it("is recorded, redacted from both campaigns and searched for", async () => {
    await sync();
    expect(read(ORLO_FILE)).toContain("vaultName: Old Bram the Traitor");
    expect(read(FERRY_FILE)).not.toContain("vaultName");
    // As on a computer that never synced: the note itself is enough.
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });

    expect((await build()).ok).toBe(true);
    expect(shipped()).toContain("Rowed by");
    for (const c of ["main", "sandbox"]) {
      expect(shipped(c)).not.toMatch(/bram|traitor|a friend/i);
    }
    const mustNotShip = path.join(path.dirname(store()), "must-not-ship.json");
    expect(JSON.parse(fs.readFileSync(mustNotShip, "utf8")).names).toContain(
      "Old Bram the Traitor",
    );
    fs.writeFileSync(path.join(store(), "x.json"), '{"a":"old bram the traitor"}');
    expect(scanArtifactForSecrets(store(), secrets()).hits.map((h) => h.match.name)).toEqual([
      "Old Bram the Traitor",
    ]);
  });

  it("is recorded when the note got another title but kept its id", async () => {
    const BRAM = "03_Entities/People/Old Bram.md";
    const BRAM_FILE = "content-next/quessaly/npcs/old-bram.md";
    inVault(BRAM, "---\ntags: [npc]\n---\nHe sold the harbour.\n");
    inVault(FERRY, "Rowed by [[Old Bram]].\n");
    await sync();
    expect(read(BRAM_FILE)).not.toContain("vaultName");
    inVault(BRAM, "---\ntitle: Orlo of Reeds\ntags: [npc]\n---\nHe sold the harbour.\n");
    await sync();
    expect(read(BRAM_FILE)).toMatch(/title: Orlo of Reeds[^]*vaultName: Old Bram/);
    // The note alone is enough; an earlier Sync wrote it without the file name.
    fs.rmSync(path.join(root, ".local-atlas"), { recursive: true });
    for (const text of [read(BRAM_FILE), read(BRAM_FILE).replace(/ *vaultName: .*\n/, "")]) {
      fs.writeFileSync(path.join(root, BRAM_FILE), text);
      expect((await build()).ok).toBe(true);
      expect(shipped()).toContain("Rowed by");
      expect(shipped()).not.toMatch(/bram/i);
    }
  });

  it("links to the note when players may see it", async () => {
    inVault(ORLO, "---\ntitle: Master Orlo\natlas: { visibility: player }\n---\nA ferryman.\n");
    await sync();
    expect((await build()).ok).toBe(true);
    expect(shipped()).toContain('data-entity-id=\\"master-orlo\\"');
  });

  it("belongs to the hidden note when two notes have it, and never beats a title", () => {
    const note = { aliases: [], isSecret: false };
    const targets = vaultNameTargets([
      { ...note, id: "a", title: "A", vaultName: "Mira" },
      { ...note, id: "b", title: "B", vaultName: "mira", isSecret: true },
      { ...note, id: "c", title: "Corven" },
      { ...note, id: "d", title: "D", vaultName: "corven", isSecret: true },
    ]);
    expect([...targets]).toEqual([["b", "mira"]]);
  });
});

describe("a DM-only vault note Sync never writes", () => {
  beforeEach(() =>
    inVault(FERRY, "Sworn in [[The Drowned Bargain]] and [[Pact of Nine Eels|the pact]].\n"),
  );

  it("is redacted by file name, title and alias, with a warning", async () => {
    await sync();
    const result = await build();
    expect(result.ok).toBe(true);
    expect(shipped()).toContain("Sworn in");
    for (const c of ["main", "sandbox"]) {
      expect(shipped(c)).not.toMatch(/drowned bargain|nine eels|the pact/i);
    }
    expect(scanArtifactForSecrets(store(), secrets()).hits).toEqual([]);
    const missing = publishWarnings(readContent(root)).filter((w) =>
      /no such note/.test(w.message),
    );
    expect(missing.filter((w) => /Bargain|Eels/.test(w.message))).toEqual([]);
  });

  it("is searched for in what the atlas says, not in the site's code or JSON keys", async () => {
    await sync();
    const dir = path.join(tmp, "out");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "app.js"), "the drowned bargain");
    fs.writeFileSync(path.join(dir, "key.json"), '{"The Drowned Bargain":1}');
    expect(scanArtifactForSecrets(dir, secrets()).hits).toEqual([]);
    fs.writeFileSync(path.join(dir, "atlas.json"), '{"body":"It was the drowned bargain."}');
    expect(scanArtifactForSecrets(dir, secrets()).hits.map((h) => h.match.name)).toEqual([
      "The Drowned Bargain",
    ]);
  });

  it("still builds without the local file, and stops on a damaged one", async () => {
    await sync();
    fs.writeFileSync(path.join(root, VAULT_NAMES_FILE), "{");
    expect((await build()).ok).toBe(false);
    fs.rmSync(path.join(root, VAULT_NAMES_FILE));
    expect((await build()).ok).toBe(true);
  });

  it("covers an unticked hidden note, which the vault still has", async () => {
    inVault(FERRY, "Rowed by [[Master Orlo]].\n");
    await sync((l) => l.key === FERRY);
    expect(fs.existsSync(path.join(root, ORLO_FILE))).toBe(false);
    expect((await build()).ok).toBe(true);
    expect(shipped()).not.toMatch(/orlo/i);
  });
});

describe("the list of vault names", () => {
  const listed = () => JSON.parse(read(VAULT_NAMES_FILE)).worlds.quessaly as string[];

  it("holds names only, and none that a player note or a template has", () => {
    inVault("01_Lore/Corven.md", "Known to all.\n");
    inVault("00_SessionNotes/Corven.md", "Known to few.\n");
    inVault("99_Templates/Villain.md", "Name:\n");
    inVault(".obsidian/Junk.md", "x\n");
    inVault("01_Lore/Tagged.md", "---\natlas: { visibility: dm }\n---\nx\n");
    inVault("01_Lore/Broken.md", "---\ntitle: [\n---\nx\n");
    expect(collectVaultNames(vault, RULE)).toMatchObject({
      names: [
        "Broken",
        "Master Orlo",
        "Old Bram the Traitor",
        "Pact of Nine Eels",
        "Tagged",
        "The Drowned Bargain",
      ],
      open: ["Corven"],
      // Broken.md may have had a title and aliases, so the names of before stay too.
      complete: false,
    });
  });

  it("is not made by a check, but a check brings an old one up to date", async () => {
    const check = () =>
      importCheckRoute.handle({ root, body: request() } as unknown as Parameters<
        typeof importCheckRoute.handle
      >[0]);
    await check();
    expect(fs.existsSync(path.join(root, VAULT_NAMES_FILE))).toBe(false);
    await sync();
    expect(listed()).toContain("The Drowned Bargain");
    fs.renameSync(path.join(vault, PLOT), path.join(vault, "10_DMNotesAndSecrets/Eel Plot.md"));
    await check();
    expect(listed()).toContain("Eel Plot");
  });

  it("keeps the old names when part of the vault can't be read", () => {
    saveVaultNames(root, "quessaly", { names: ["A Name"], complete: true });
    saveVaultNames(root, "quessaly", { names: ["B Name"], complete: false });
    expect(listed()).toEqual(["A Name", "B Name"]);
  });

  it("keeps the names of a note with a git merge in it (R-97)", async () => {
    const plot = fs.readFileSync(path.join(vault, PLOT), "utf8");
    const merge = (a: string, b: string) => `<<<<<<< HEAD\n${a}=======\n${b}>>>>>>> other\n`;
    const names = ["Pact of Nine Eels", "The Drowned Bargain"];
    // In its text: the names can still be read.
    inVault(PLOT, plot + merge("One.\n", "Two.\n"));
    const found = collectVaultNames(vault, RULE);
    expect(found.names).toEqual(expect.arrayContaining(names));
    expect(found.complete).toBe(false);
    // In its properties: they can't, so the list keeps what it had.
    inVault(PLOT, plot);
    await sync();
    inVault(
      PLOT,
      plot.replace(/aliases.*\n/, (t) => merge(t, "aliases: []\n")),
    );
    inVault(FERRY, "It began with the [[Pact of Nine Eels]].\n");
    await sync();
    expect(listed()).toEqual(expect.arrayContaining(names));
    expect((await build()).ok).toBe(true);
    expect(shipped()).toContain("It began with");
    expect(shipped()).not.toMatch(/nine eels/i);
  });

  it("reads names out of properties that YAML can't read, also at the first sync (R-97)", async () => {
    const plot = fs.readFileSync(path.join(vault, PLOT), "utf8");
    inVault(PLOT, plot.replace(/^---\n/, '---\nmood: "never closed\n'));
    inVault(FERRY, "It began with the [[Pact of Nine Eels]].\n");
    await sync();
    expect(listed()).toEqual(expect.arrayContaining(["Pact of Nine Eels", "The Drowned Bargain"]));
    expect((await build()).ok).toBe(true);
    expect(shipped()).toContain("It began with");
    expect(shipped()).not.toMatch(/nine eels/i);
  });

  it.each([
    [
      "title: Old Varn\naliases:\n  - 'The Crow'\n  - Red Hand # his gang\ntags:\n  - npc",
      ["Old Varn", "The Crow", "Red Hand"],
    ],
    [
      'title: "Old Varn\naliases: [The Crow, "Red Hand"]\nmood: grim',
      ["Old Varn", "The Crow", "Red Hand"],
    ],
    [
      "aliases: [The Crow,\n  Red Hand]\n<<<<<<< HEAD\ntitle: Old Varn\n=======\ntitle: Varn\n>>>>>>> b",
      ["The Crow", "Red Hand", "Old Varn", "Varn"],
    ],
    [
      "aliases:\n<<<<<<< HEAD\n- The Crow\n=======\n- Red Hand\n>>>>>>> b",
      ["The Crow", "Red Hand"],
    ],
    ["atlas:\n  aliases: The Crow\n  title: ab", ["The Crow"]],
    [
      'aliases: ["Varn, the Old", \'The "Crow"\', Red Hand]\nmood: "x',
      ["Varn, the Old", 'The "Crow"', "Red Hand"],
    ],
    ["title: >-\n  Old Varn\n  the Traitor\nmood: grim", ["Old Varn the Traitor"]],
    ["title:\n  Old Varn\nalias: 'Varn''s Oath'", ["Old Varn", "Varn's Oath"]],
    [
      "title: &t Old Varn\naliases: [The Crow,\nRed Hand]\nmood: x",
      ["Old Varn", "The Crow", "Red Hand"],
    ],
    [
      'atlas: { title: Old Varn, aliases: [The Crow, "Red Hand"], x: 1 }',
      ["Old Varn", "The Crow", "Red Hand"],
    ],
    // What comes after the aliases is no name.
    ["atlas:\n  aliases:\n    - The Crow\n  tags:\n    - lantern\n  type: npc", ["The Crow"]],
    ["aliases: Varn, the Old\nx: [", ["Varn, the Old", "Varn", "the Old"]],
    ["aliases:\n  - The Crow\n  # his gang\n\n  - Red Hand", ["The Crow", "Red Hand"]],
    ["aliases: [The Crow\ntags: [lantern]", ["The Crow"]],
  ])("names in broken properties, case %#", (properties, names) => {
    // The text is no property. In a merge it is read too: a second note may start anywhere in it.
    const text = properties.includes("<<<") ? "Text." : "title: Not This";
    expect(namesInRawText(`---\n${properties}\n---\n${text}\n`)).toEqual(names);
    expect(namesInRawText(`---\r\n${properties.replace(/\n/g, "\r\n")}\r\n---\r\n`)).toEqual(names);
  });

  it("reads both notes of a merge of two whole notes, and one that starts with an empty line", () => {
    const side = (title: string) => `---\ntitle: ${title}\n---\nText.\n`;
    const merged = `<<<<<<< HEAD\n${side("Old Varn")}=======\n${side("The Crow")}>>>>>>> b\n`;
    expect(namesInRawText(merged)).toEqual(["Old Varn", "The Crow"]);
    inVault("00_SessionNotes/Late.md", `\n${side("The Red Hand")}`);
    expect(collectVaultNames(vault, RULE).names).toContain("The Red Hand");
  });

  it("takes no bullets from the text when the properties have no end", () => {
    expect(namesInRawText("---\naliases:\n  - The Crow\n\n- lantern\n")).toEqual(["The Crow"]);
  });

  it("reads a line of a million spaces at once", () => {
    const ms = quickest(400, () => namesInRawText(`---\ntitle: a${" ".repeat(1_000_000)}b\n---\n`));
    expect(ms).toBeLessThan(400);
  });

  it.each([
    "---\ntitle: The Red Hand\n---\n---\natlas:\n  visibility: dm\n---\n",
    "---\natlas:\n  visibility: player\n---\n\n---\natlas: { visibility: dm }\n---\n",
    "—\ntitle: The Red Hand\nvisibility: dm\n—\n",
    "---\n“visibility”: “dm”\n---\n",
    "Plans.\n---\npublish: false\n---\n",
    "Plans.\n---\r\natlas.visibility: dm\r\n",
    "visibility:: dm\n",
    "```yaml\nvisibility: [dm] # not yet\n```\n",
  ])(
    "a note whose text says it is hidden never ships from a player folder, case %#",
    async (top) => {
      inVault("01_Lore/The Red Hand.md", `${top}Their plan.\n`);
      await sync();
      expect((await build()).ok).toBe(true);
      expect(shipped()).not.toMatch(/red hand|their plan/i);
    },
  );

  it("a hidden note in a player folder stays hidden with an empty line above its properties (R-97)", async () => {
    inVault(
      "01_Lore/Late.md",
      "\n---\ntitle: The Red Hand\natlas:\n  visibility: dm\n---\nTheir plan.\n",
    );
    inVault(FERRY, "It began with [[The Red Hand]].\n");
    await sync();
    expect((await build()).ok).toBe(true);
    expect(shipped()).toContain("It began with");
    expect(shipped()).not.toMatch(/red hand|their plan/i);
    expect(listed()).toContain("The Red Hand");
  });

  it("leaves out names the world already uses", async () => {
    inVault("10_DMNotesAndSecrets/Quessaly.md", "Plans for the world.\n");
    await sync();
    expect(listed()).toContain("Quessaly");
    expect(secrets().map((s) => s.name)).not.toContain("Quessaly");
  });
});
