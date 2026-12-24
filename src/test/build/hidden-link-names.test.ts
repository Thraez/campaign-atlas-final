// @vitest-environment node
/**
 * R-79, review of the merged work: links that let a hidden name through, or
 * stopped a publish without need. Each case is an invented note added to a
 * copy of the test world, built for players.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuild } from "../../../scripts/build-atlas";
import { saveVaultNames } from "../../../scripts/atlas/vaultNames";
import {
  deriveSecretsFromVault,
  scanArtifactForSecrets,
} from "../../../scripts/check-derived-secrets";

const REPO = path.resolve(__dirname, "../../..");
let root: string;

const at = (rel: string) => path.join(root, "content-next/quessaly", rel);
const configPath = () => path.join(root, "atlas.config.json");

function note(rel: string, title: string, visibility: string, body: string, atlas = "") {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(
    at(rel),
    `---\ntitle: ${title}\natlas:\n  visibility: ${visibility}\n${atlas}---\n${body}\n`,
  );
}
/** A note players of `main` get, with `body`. */
const ferry = (body: string) => note("lore/night-ferry.md", "The Night Ferry", "player", body);
const vaultHas = (...names: string[]) =>
  saveVaultNames(root, "quessaly", { names, complete: true });

const build = () => runBuild({ player: true, strict: true, campaign: "main" }, root);
const storeDir = () => path.join(root, ".atlas-campaigns/main/atlas");
interface Shipped {
  id: string;
  body: string;
  bodyHtml: string;
  links: { resolvedId?: string }[];
}
const entity = (id: string): Shipped =>
  JSON.parse(fs.readFileSync(path.join(storeDir(), "atlas.json"), "utf8")).entities.find(
    (e: Shipped) => e.id === id,
  );
/** The ferry note as built, both its markdown and its HTML. */
async function ferryText(): Promise<string> {
  const r = await build();
  expect(r, r.error).toMatchObject({ ok: true });
  const { body, bodyHtml } = entity("the-night-ferry");
  return `${body}\n${bodyHtml}`;
}
const scanHits = () =>
  scanArtifactForSecrets(storeDir(), deriveSecretsFromVault(configPath(), "main")).hits.map(
    (h) => h.match.name,
  );

beforeEach(() => {
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hidden-links-")));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), configPath());
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a hidden note named by its id", () => {
  it.each(["npcs/old-manor.md", "_dm/old-manor.md"])("%s is redacted", async (rel) => {
    note(rel, "Vorn", "dm", "Plans.", "  id: old-manor\n");
    ferry("They fear [[old-manor|the keep]], [[Old Manor]] and [[places/old-manor|it]].");
    expect(await ferryText()).not.toMatch(/keep|manor|\bit\b/i);
  });

  it("stops the publish when its id is written beside the link", async () => {
    note("npcs/old-manor.md", "Vorn", "dm", "Plans.", "  id: old-manor\n");
    ferry("They fear [[Vorn]] of the Old Manor.");
    expect(await build()).toMatchObject({ ok: false, exitCode: 12 });
  });

  it("leaves a player note's own name to that note", async () => {
    note("npcs/old-manor.md", "Vorn", "dm", "Plans.", "  id: old-manor\n");
    note("places/the-house.md", "Old Manor", "player", "A house.", "  id: the-house\n");
    ferry("Near [[Old Manor]].");
    await ferryText();
    expect(entity("the-night-ferry").links[0].resolvedId).toBe("the-house");
  });

  it("does not search for a file name that is a player note's id", async () => {
    note("npcs/pike.md", "Vorn", "dm", "Plans.", "  id: vorn\n");
    note("places/pike-house.md", "House of Reeds", "player", "A house.", "  id: pike\n");
    ferry("They fear [[pike|the lord]].");
    expect(await ferryText()).not.toContain("the lord");
  });
});

describe("a hidden note's Obsidian file name", () => {
  const hidden = (vaultName: string) =>
    note("npcs/vorn.md", "Vorn", "dm", "Plans.", `  vaultName: ${vaultName}\n`);

  it.each(["Grey Heron", "Vex"])("%s is redacted with a folder too", async (name) => {
    hidden(name);
    ferry(`Rowed by [[${name}]], [[03_People/${name}|him]] and [[03_People/${name}]].`);
    expect(await ferryText()).not.toMatch(new RegExp(`${name}|him`));
  });

  it("stops the publish when it is written beside the link", async () => {
    // As two notes the DM hid share it: whichever the link leads to.
    hidden("Grey Heron");
    note(
      "npcs/orlo.md",
      "Orlo",
      "dm",
      "Plans.",
      "  vaultName: Grey Heron\n  aliases: [Eel King]\n",
    );
    ferry("Rowed by [[Vault/Grey Heron|him]], that is the Grey Heron.");
    expect(await build()).toMatchObject({ ok: false, exitCode: 12 });
  });
});

describe("a name of the vault's DM-only notes", () => {
  const pinLabel = (label: string, visibility = "dm") => {
    const file = at("_atlas/world.yaml");
    const was = "{ note: the-lantern-arch, x: 150, y: 345, visibility: player }";
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain(was);
    fs.writeFileSync(
      file,
      text.replace(
        was,
        `{ note: the-lantern-arch, x: 150, y: 345, visibility: ${visibility}, label: ${label} }`,
      ),
    );
  };

  it("stays hidden when a hidden pin has it as its label", async () => {
    pinLabel("Smugglers Cellar");
    vaultHas("Smugglers Cellar");
    ferry("Unloaded in [[Smugglers Cellar]].");
    expect(await ferryText()).not.toContain("Smugglers");
    expect(scanHits()).toEqual([]);
    fs.writeFileSync(path.join(storeDir(), "x.json"), '{"a":"the smugglers cellar"}');
    expect(scanHits()).toEqual(["Smugglers Cellar"]);
  });

  it("stays hidden when a note has it only as its id", async () => {
    vaultHas("Marra Quillon Plot", "Odd Plan");
    note("lore/plan.md", "The Plan", "player", "Known to all.", "  id: odd-plan\n");
    ferry("Sworn in [[Odd Plan]].");
    expect(await ferryText()).not.toContain("Odd Plan");
    expect(scanHits()).toEqual([]);
  });

  it("is no secret where players get it: a map, an area, a pin's label, a month, an id", async () => {
    pinLabel("Quillon Stair", "player");
    vaultHas("Oskmark", "Reedmere", "Quillon Stair", "Frostwick", "main");
    ferry("From [[Reedmere]] up [[Quillon Stair]] in [[Frostwick]].");
    expect(await ferryText()).toMatch(/Reedmere.*Quillon Stair.*Frostwick/);
    expect(scanHits()).toEqual([]);
  });

  it("is redacted where the campaign hides the area that has it", async () => {
    vaultHas("Heron Flats");
    ferry("Over [[Heron Flats]].");
    expect(await ferryText()).not.toContain("Heron");
  });
});

it("redacts a link to a hidden pin's label, whatever the vault has", async () => {
  const file = at("_atlas/world.yaml");
  const pin = "{ note: marra-quillon, x: 60, y: 180, visibility: player";
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(
    file,
    text.replace(
      `${pin} }`,
      `${pin} }\n      - { note: marra-quillon, x: 70, y: 180, visibility: dm, label: Smugglers Cellar }\n      - { note: marra-quillon, x: 80, y: 180, visibility: dm, label: Reedmere }`,
    ),
  );
  ferry("Unloaded in [[Smugglers Cellar]] by [[Reedmere]].");
  const text2 = await ferryText();
  expect(text2).not.toContain("Smugglers");
  expect(text2).toContain("Reedmere");
});

describe("a new note with a name an archived one had", () => {
  const linked = "Rowed by [[Mira Vale]].";
  const newMira = () => note("npcs/mira.md", "Mira Vale", "player", "A rower.");

  it.each([
    ["title", "Mira Vale", ""],
    ["alias", "The Rower", "  aliases: [Mira Vale]\n"],
  ])("gets the links, whether it was the archived %s", async (_what, title, aliases) => {
    note("archive/mira.md", title, "dm", "Old plans.", `  id: mira-old\n${aliases}`);
    newMira();
    ferry(linked);
    expect(await ferryText()).toContain("Mira Vale");
    expect(entity("the-night-ferry").links[0].resolvedId).toBe("mira-vale");
    expect(scanHits()).toEqual([]);
  });

  it("keeps the archived note's other names secret", async () => {
    const other = "  id: mira-old\n  aliases: [Eel Queen]\n  vaultName: Grey Heron\n";
    note("archive/mira.md", "Mira Vale", "dm", "Old plans.", other);
    newMira();
    ferry(`${linked} She is no [[Eel Queen|queen]], [[Grey Heron|bird]] or [[mira-old|crone]].`);
    expect(await ferryText()).not.toMatch(/queen|heron|bird|crone/i);
    ferry(`${linked} She is no [[Eel Queen]], no Grey Heron.`);
    expect(await build()).toMatchObject({ ok: false, exitCode: 12 });
  });

  it("does nothing for a campaign that doesn't get the new note", async () => {
    note("archive/mira.md", "Mira Vale", "dm", "Old plans.", "  id: mira-old\n");
    note("npcs/mira.md", "Mira Vale", "dm", "A rower.");
    ferry(linked);
    expect(await ferryText()).not.toContain("Mira");
  });

  it("does nothing when another hidden folder has a note with the archived one's id", async () => {
    note("archive/mira.md", "Mira Vale", "dm", "Old plans.", "  id: mira-old\n");
    note("deprecated/mira.md", "Mira Vale", "dm", "Plans.", "  id: mira-old\n");
    newMira();
    ferry(linked);
    expect(await build()).toMatchObject({ ok: false, exitCode: 12 });
  });

  it.each(["_dm/mira.md", "_drafts/mira.md", "archive/_dm/mira.md"])(
    "does nothing for %s",
    async (rel) => {
      note(rel, "Mira Vale", "dm", "Plans.", "  id: mira-old\n");
      newMira();
      ferry(linked);
      expect(await build()).toMatchObject({ ok: false, exitCode: 12 });
    },
  );
});
