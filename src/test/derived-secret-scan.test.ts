/**
 * Tests for the derived-secret scanner.
 *
 * Two layers covered here:
 *   1. Unit tests on the derivation rules — what names get extracted from
 *      a vault, what gets filtered out as too generic.
 *   2. End-to-end-ish test: derive secrets from the atlas-build fixture
 *      vault (which has real hidden/dm entities with non-trivial names),
 *      plant a hit and a clean control, verify the scanner reports the
 *      hit and clears the control.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  deriveSecretsFromVault,
  foreignCampaignRefs,
  run,
  scanArtifactForSecrets,
  secretsFromMustNotShip,
} from "../../scripts/check-derived-secrets";
import { findSecretsInText } from "../../scripts/atlas/secretSearch";

const ROOT = path.resolve(__dirname, "../..");
const FIXTURE_CONFIG = path.resolve(__dirname, "fixtures/atlas-build/atlas.config.json");

describe("deriveSecretsFromVault", () => {
  it("extracts non-generic titles/ids/aliases for dm and hidden entities", () => {
    const secrets = deriveSecretsFromVault(FIXTURE_CONFIG);
    const names = new Set(secrets.map((s) => s.name));
    // Both the dm-visibility and hidden-visibility fixtures should contribute.
    expect(names.has("Secret Lair")).toBe(true);
    expect(names.has("Hidden Thing")).toBe(true);
    // Slug forms also tracked, since they appear in id-shaped output too.
    expect(names.has("secret-lair")).toBe(true);
    expect(names.has("hidden-thing")).toBe(true);
  });

  it("filters out generic short names (under length threshold)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "derived-generic-"));
    try {
      const contentDir = path.join(tmp, "content/test");
      fs.mkdirSync(contentDir, { recursive: true });
      // Title is exactly the kind of generic name we should skip.
      fs.writeFileSync(
        path.join(contentDir, "The.md"),
        "---\ntitle: The\natlas:\n  visibility: dm\n---\nbody\n",
      );
      fs.writeFileSync(
        path.join(tmp, "atlas.config.json"),
        JSON.stringify({
          contentRoot: "content",
          outputDir: "out",
          defaultWorld: "test",
          include: [],
          exclude: [],
        }),
      );
      const secrets = deriveSecretsFromVault(path.join(tmp, "atlas.config.json"));
      expect(secrets.find((s) => s.name === "The")).toBeUndefined();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // R-19 review: the content root's own README.md is the folder's readme, not a
  // note; excluded, it would make "README" (in every site bundle) a secret.
  // A hidden note titled "Readme" is still one.
  it("skips the content root's excluded README.md, not a hidden note titled Readme", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "derived-readme-"));
    try {
      const contentDir = path.join(tmp, "content");
      fs.mkdirSync(path.join(contentDir, "_dm"), { recursive: true });
      fs.writeFileSync(path.join(contentDir, "README.md"), "# About this folder\n");
      const config = (exclude: string[]) => {
        fs.writeFileSync(
          path.join(tmp, "atlas.config.json"),
          JSON.stringify({
            contentRoot: "content",
            outputDir: "out",
            defaultWorld: "test",
            include: [],
            exclude,
          }),
        );
        return deriveSecretsFromVault(path.join(tmp, "atlas.config.json"));
      };
      expect(config(["README.md", "**/_dm/**"]).map((s) => s.name)).not.toContain("README");
      // With frontmatter it is a note, and a hidden one counts.
      fs.writeFileSync(
        path.join(contentDir, "README.md"),
        "---\ntitle: Gloomharbour Ledger\n---\nbody\n",
      );
      expect(config(["README.md"]).map((s) => s.name)).toContain("Gloomharbour Ledger");
      fs.writeFileSync(path.join(contentDir, "README.md"), "# About this folder\n");

      fs.writeFileSync(
        path.join(contentDir, "_dm", "tower-key.md"),
        "---\ntitle: Readme\natlas:\n  visibility: dm\n---\nbody\n",
      );
      const secrets = config(["README.md", "**/_dm/**"]);
      expect(secrets.map((s) => s.name)).toContain("Readme");
      const r = scanArtifactForSecrets(
        (() => {
          const out = path.join(tmp, "site");
          fs.mkdirSync(out, { recursive: true });
          fs.writeFileSync(path.join(out, "page.txt"), "see the Readme for details");
          return out;
        })(),
        secrets,
      );
      expect(r.hits.map((h) => h.match.name)).toContain("Readme");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("does NOT derive secrets from public/rumor entities", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "derived-public-"));
    try {
      const contentDir = path.join(tmp, "content/test");
      fs.mkdirSync(contentDir, { recursive: true });
      fs.writeFileSync(
        path.join(contentDir, "Public-Name-That-Is-Long-Enough.md"),
        "---\ntitle: Visible Settlement\natlas:\n  visibility: player\n---\n",
      );
      fs.writeFileSync(
        path.join(tmp, "atlas.config.json"),
        JSON.stringify({
          contentRoot: "content",
          outputDir: "out",
          defaultWorld: "test",
          include: [],
          exclude: [],
        }),
      );
      const secrets = deriveSecretsFromVault(path.join(tmp, "atlas.config.json"));
      expect(secrets).toHaveLength(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("treats atlas.publish: false as a derive trigger even with default visibility", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "derived-unpub-"));
    try {
      const contentDir = path.join(tmp, "content/test");
      fs.mkdirSync(contentDir, { recursive: true });
      fs.writeFileSync(
        path.join(contentDir, "Quietly-Excluded.md"),
        "---\ntitle: Quietly Excluded\natlas:\n  publish: false\n---\n",
      );
      fs.writeFileSync(
        path.join(tmp, "atlas.config.json"),
        JSON.stringify({
          contentRoot: "content",
          outputDir: "out",
          defaultWorld: "test",
          include: [],
          exclude: [],
        }),
      );
      const secrets = deriveSecretsFromVault(path.join(tmp, "atlas.config.json"));
      const names = secrets.map((s) => s.name);
      expect(names).toContain("Quietly Excluded");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

/** A throwaway vault with the real config's excludes; returns the config path. */
function tempVault(notes: Record<string, string>): { config: string; root: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "derived-vault-"));
  for (const [rel, text] of Object.entries(notes)) {
    const file = path.join(root, "content", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const config = path.join(root, "atlas.config.json");
  fs.writeFileSync(
    config,
    JSON.stringify({
      contentRoot: "content",
      outputDir: "out",
      defaultWorld: "test",
      include: ["**/*.md"],
      exclude: ["**/_drafts/**", "**/_dm/**", "**/archive/**", "**/deprecated/**"],
    }),
  );
  return { config, root };
}

describe("derived secrets match what the build ships", () => {
  it("an untitled dm note contributes the build's title-cased title", () => {
    const v = tempVault({ "w/isle-de-marque.md": "---\natlas:\n  visibility: dm\n---\n" });
    try {
      const names = deriveSecretsFromVault(v.config).map((s) => s.name);
      expect(names).toContain("Isle De Marque");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("a player note naming a dm note in any case fails the scan", () => {
    const v = tempVault({ "w/isle-de-marque.md": "---\natlas:\n  visibility: dm\n---\n" });
    const out = path.join(v.root, "out");
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, "atlas.json"), '{"body":"Ships sail to isle de marque."}');
    try {
      const r = scanArtifactForSecrets(out, deriveSecretsFromVault(v.config));
      expect(r.hits.map((h) => h.match.name)).toContain("Isle De Marque");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("titles from _dm/ and _drafts/ are in the list", () => {
    const v = tempVault({
      "w/_dm/drowned-temple.md": "---\ntitle: Drowned Temple of Nepheth\n---\n",
      "w/_drafts/the-ninth-bell.md": "---\natlas:\n  visibility: dm\n---\n",
    });
    try {
      const names = deriveSecretsFromVault(v.config).map((s) => s.name);
      expect(names).toContain("Drowned Temple of Nepheth");
      expect(names).toContain("The Ninth Bell");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("a _dm/ note is guarded even when tagged player: the build never ships it", () => {
    const v = tempVault({
      "w/_dm/villain-lair.md": "---\ntitle: Villain Lair\natlas:\n  visibility: player\n---\n",
    });
    try {
      const names = deriveSecretsFromVault(v.config).map((s) => s.name);
      expect(names).toContain("Villain Lair");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("a hand-typed hyphenated title is also guarded with spaces", () => {
    const v = tempVault({
      "w/rift.md": "---\ntitle: Khal-Azum Rift\natlas:\n  visibility: dm\n---\n",
    });
    try {
      const names = deriveSecretsFromVault(v.config).map((s) => s.name);
      expect(names).toContain("Khal-Azum Rift");
      expect(names).toContain("Khal Azum Rift");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("a note with no visibility is dm (ADR-0001), so its title is a secret", () => {
    const v = tempVault({ "w/corven.md": "---\ntitle: Corven Ashmere\n---\n" });
    try {
      const names = deriveSecretsFromVault(v.config).map((s) => s.name);
      expect(names).toContain("Corven Ashmere");
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("a legacy publish: true note is not a secret", () => {
    const v = tempVault({
      "w/harbour.md": "---\ntitle: Grey Harbour\natlas:\n  publish: true\n---\n",
    });
    try {
      expect(deriveSecretsFromVault(v.config)).toHaveLength(0);
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });

  it("matches whole words only, so a secret name inside a longer word is not a hit", () => {
    const v = tempVault({ "w/mira.md": "---\ntitle: Mira\natlas:\n  visibility: dm\n---\n" });
    const out = path.join(v.root, "out");
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, "atlas.json"), '{"body":"A miracle at Admiral Point."}');
    try {
      expect(scanArtifactForSecrets(out, deriveSecretsFromVault(v.config)).hits).toEqual([]);
    } finally {
      fs.rmSync(v.root, { recursive: true, force: true });
    }
  });
});

describe("scanArtifactForSecrets", () => {
  let tmpRoot: string;
  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-derived-scan-"));
  });
  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("flags a planted hit in atlas.json shape, reports source field+file", () => {
    const dir = path.join(tmpRoot, "leaky");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "atlas.json"),
      JSON.stringify({
        entities: [{ id: "x", title: "x", body: "Players see: Secret Lair" }],
      }),
    );
    const secrets = deriveSecretsFromVault(FIXTURE_CONFIG);
    const r = scanArtifactForSecrets(dir, secrets);
    expect(r.hits.length).toBeGreaterThan(0);
    const hit = r.hits.find((h) => h.match.name === "Secret Lair");
    expect(hit).toBeDefined();
    expect(hit!.match.field).toBe("title");
  });

  // In JSON a line break is written `\\n`, and that n stood right before the name (R-88).
  it.each([
    ["after a line break", "Beware of\nSecret Lair"],
    ["after a tab", "Beware of\tSecret Lair"],
    ["over two lines", "Beware of the Secret\nLair"],
    ["with a hard space", "the Secret&nbsp;Lair"],
    ["with a tag in it", "the <em>Secret</em> <b>La</b>ir"],
  ])("finds a name %s", (label, summary) => {
    const dir = path.join(tmpRoot, label);
    fs.mkdirSync(dir, { recursive: true });
    const entity = { id: "x", title: "x", summary, aliases: ["Lair of no Secret"] };
    fs.writeFileSync(path.join(dir, "atlas.json"), JSON.stringify({ entities: [entity] }));
    const secret = { name: "Secret Lair", source: "x.md", field: "title" as const };
    const names = (s: object) =>
      scanArtifactForSecrets(dir, [{ ...secret, ...s }]).hits.map((h) => h.match.name);
    expect(names({})).toEqual(["Secret Lair"]);
    expect(names({ textOnly: true })).toEqual(["Secret Lair"]);
    expect(names({ name: "Secret Lairs" })).toEqual([]);
  });

  it("clean artifact passes", () => {
    const dir = path.join(tmpRoot, "clean");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "atlas.json"),
      JSON.stringify({ entities: [{ id: "thornhold", title: "Thornhold" }] }),
    );
    const secrets = deriveSecretsFromVault(FIXTURE_CONFIG);
    const r = scanArtifactForSecrets(dir, secrets);
    expect(r.hits).toEqual([]);
  });

  it("ignores non-text file extensions", () => {
    const dir = path.join(tmpRoot, "binary");
    fs.mkdirSync(dir, { recursive: true });
    // Planting the literal string in a non-text extension should not count.
    fs.writeFileSync(path.join(dir, "leak.png"), "Secret Lair contents");
    const secrets = deriveSecretsFromVault(FIXTURE_CONFIG);
    const r = scanArtifactForSecrets(dir, secrets);
    expect(r.hits).toEqual([]);
  });
});

/**
 * R-17: a v2 campaign store's must-not-ship file, beside the store. Its ids
 * and names are scanned for as vault secrets are; its image paths through
 * the resolver's normalizePath, whole, also at the end of a longer path.
 */
describe("must-not-ship file (R-17)", () => {
  let tmp: string;
  let file: string;
  let store: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "derived-mns-"));
    store = path.join(tmp, "sandbox", "atlas");
    fs.mkdirSync(store, { recursive: true });
    file = path.join(tmp, "sandbox", "must-not-ship.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        campaign: "sandbox",
        ids: ["brindlecross", "dm"],
        names: ["Brindlecross Bells", "Map", 'The "Bell" Tower'],
        paths: ["./Images\\Brindlecross.PNG"],
        pinLocations: [],
        otherCampaigns: [{ id: "main", name: "Lantern Road" }],
      }),
    );
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const hitsFor = (text: string, field?: string) => {
    fs.writeFileSync(path.join(store, "atlas.json"), text);
    const secrets = secretsFromMustNotShip(file).filter((s) => !field || s.field === field);
    return scanArtifactForSecrets(store, secrets).hits.map((h) => h.match.name);
  };

  it("reads ids and names (generic ones dropped), other campaigns' names, and normalised paths", () => {
    const s = secretsFromMustNotShip(file);
    expect(s.map((e) => [e.field, e.name])).toEqual([
      ["id", "brindlecross"],
      ["title", "Brindlecross Bells"],
      ["title", 'The "Bell" Tower'],
      ["title", "Lantern Road"],
      ["path", "images/brindlecross.png"],
    ]);
  });

  it("flags another campaign's name, but not its id as a word", () => {
    expect(hitsFor(JSON.stringify({ body: "Unlike the Lantern Road crew." }))).toEqual([
      "Lantern Road",
    ]);
    expect(hitsFor(JSON.stringify({ body: "She works the main road." }))).toEqual([]);
  });

  it("flags a name holding a quote in its JSON-escaped form", () => {
    expect(hitsFor(JSON.stringify({ body: 'Up The "Bell" Tower.' }))).toEqual(['The "Bell" Tower']);
  });

  it("run exits 12 on another campaign's id in a campaign field, or a store not its own", () => {
    const own = { campaign: { id: "sandbox", name: "Sandbox" } };
    const runWith = (json: unknown) => {
      fs.writeFileSync(path.join(store, "atlas.json"), JSON.stringify(json));
      return run({ dir: store, config: FIXTURE_CONFIG, mustNotShip: file });
    };
    expect(runWith({ ...own, body: "the main road" })).toBe(0);
    expect(runWith({ ...own, entities: [{ id: "x", campaignId: "main" }] })).toBe(12);
    expect(runWith({ ...own, maps: [{ id: "m", visibility: { main: "open" } }] })).toBe(12);
    expect(runWith({ campaign: { id: "main", name: "Main" } })).toBe(12);
    expect(runWith({ body: "no campaign field" })).toBe(12);
  });

  it("flags a path in a markdown link or image and in an unquoted HTML attribute", () => {
    expect(hitsFor(JSON.stringify({ body: "![x](images/brindlecross.png)" }), "path")).toEqual([
      "images/brindlecross.png",
    ]);
    expect(hitsFor(JSON.stringify({ body: "<img src=images/brindlecross.png>" }), "path")).toEqual([
      "images/brindlecross.png",
    ]);
  });

  it("flags an id or name, whole word, any case", () => {
    expect(hitsFor(JSON.stringify({ bodyHtml: "the BRINDLECROSS bells" }))).toEqual([
      "brindlecross",
      "Brindlecross Bells",
    ]);
    expect(hitsFor(JSON.stringify({ body: "brindlecrossing" }))).toEqual([]);
  });

  it("flags a path after any character that can't be part of a path", () => {
    for (const body of [
      "See <images/brindlecross.png>.",
      "&lt;images/brindlecross.png&gt;",
      "<b>images/brindlecross.png</b>",
      "art:images/brindlecross.png",
      "a,images/brindlecross.png",
      "[images/brindlecross.png]",
    ]) {
      expect(hitsFor(JSON.stringify({ body }), "path"), body).toEqual(["images/brindlecross.png"]);
    }
    expect(hitsFor(JSON.stringify({ body: "my_images/brindlecross.png" }), "path")).toEqual([]);
  });

  it("flags a path as written or inside a longer one, but not inside a longer file name", () => {
    expect(hitsFor(JSON.stringify({ src: "images/brindlecross.png" }), "path")).toEqual([
      "images/brindlecross.png",
    ]);
    expect(
      hitsFor(JSON.stringify({ src: "/atlas/assets/Images\\\\Brindlecross.png" }), "path"),
    ).toEqual(["images/brindlecross.png"]);
    expect(
      hitsFor(JSON.stringify({ src: "atlas/assets/old-images/brindlecross.png.bak" }), "path"),
    ).toEqual([]);
    expect(hitsFor(JSON.stringify({ src: "atlas/assets/maps/0a1b2c3d4e5f6a7b.png" }))).toEqual([]);
  });

  it("run fails closed (exit 1) on a malformed must-not-ship file", () => {
    const bad = path.join(tmp, "bad.json");
    fs.writeFileSync(bad, JSON.stringify({ campaign: "x" }));
    expect(run({ dir: store, config: FIXTURE_CONFIG, mustNotShip: bad })).toBe(1);
  });

  it("run exits 12 on a hit from the must-not-ship file", () => {
    fs.writeFileSync(path.join(store, "atlas.json"), JSON.stringify({ name: "Brindlecross" }));
    expect(run({ dir: store, config: FIXTURE_CONFIG, mustNotShip: file })).toBe(12);
    fs.writeFileSync(
      path.join(store, "atlas.json"),
      JSON.stringify({ campaign: { id: "sandbox" }, name: "Tallowford" }),
    );
    expect(run({ dir: store, config: FIXTURE_CONFIG, mustNotShip: file })).toBe(0);
  });
});

describe("the word check before each name's pattern (R-68)", () => {
  /** What the pattern alone finds: the word check must never drop one of these. */
  const caseBlind = (a: string, b: string) => new RegExp(`^${a}$`, "iu").test(b);
  const found = (name: string, text: string) =>
    findSecretsInText(text, [{ name, field: "name", kind: "note", source: "test" } as never])
      .length > 0;

  it("folds case as the pattern does, for every letter with a case", () => {
    const kin = new Map<string, string[]>();
    for (let c = 0; c < 0x1e944; c++) {
      if (c >= 0xd800 && c < 0xe000) continue;
      const ch = String.fromCodePoint(c);
      const forms = [ch.toLowerCase(), ch.toUpperCase(), ch.toUpperCase().toLowerCase()];
      for (const f of forms)
        if (f !== ch && caseBlind(ch, f)) kin.set(ch, [...(kin.get(ch) ?? []), f]);
    }
    expect(kin.size).toBeGreaterThan(2000);
    const missed = [...kin].flatMap(([a, list]) =>
      list.filter(
        (b) => /^[\p{L}\p{N}]$/u.test(a.normalize("NFC")) && !found(`q${a}q`, `x q${b}q y`),
      ),
    );
    expect(missed).toEqual([]);
  });

  it("still finds names with several words, marks and no letters at all", () => {
    expect(found("Straße des Königs", "die STRASSE, die STRAẞE DES KÖNIGS!")).toBe(true);
    expect(found("O'Dell-Marr", "by o'dell-marr.")).toBe(true);
    expect(found("???", "who is ??? here")).toBe(true);
    expect(found("Marr", "Marrow")).toBe(false);
  });
});

describe("foreignCampaignRefs (R-17)", () => {
  const others = ["main"];
  it("finds another campaign's id in campaign fields and per-campaign map keys", () => {
    expect(foreignCampaignRefs({ campaign: "main" }, others)).toEqual([
      'campaign: another campaign\'s id "main"',
    ]);
    expect(foreignCampaignRefs({ a: [{ campaigns: ["sandbox", "MAIN"] }] }, others)).toEqual([
      'a[0].campaigns: another campaign\'s id "MAIN"',
    ]);
    expect(foreignCampaignRefs({ x: { visibility: { main: "dm" } } }, others)).toEqual([
      "x.visibility.main: another campaign's id as a key",
    ]);
  });
  it("leaves the id alone anywhere else", () => {
    expect(
      foreignCampaignRefs({ body: "main", main: 1, layers: { main: {} }, id: "main" }, others),
    ).toEqual([]);
  });
  it("with own, requires the top-level campaign to be it", () => {
    expect(foreignCampaignRefs({ campaign: { id: "sandbox" } }, others, "sandbox")).toEqual([]);
    expect(foreignCampaignRefs({}, others, "sandbox")).toHaveLength(1);
  });
});
