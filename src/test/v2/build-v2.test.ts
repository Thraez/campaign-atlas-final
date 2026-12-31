// @vitest-environment node
/**
 * What the player build must leave out, and what it must refuse, on v2
 * content: the rules only v1 content showed until now (R-76 has the table of
 * old tests). Each test builds the small project of `scanProject.ts` with a
 * few files of its own.
 *
 * Already shown elsewhere on v2: names and paths a campaign hides (exit 12),
 * the stores and their files (`campaign-stores`), fog (`campaign-fog`), note
 * pictures (`campaign-note-images`), name collisions and sound ids (exit 10
 * and 22, `build-worlds-tree`), and a world.yaml that breaks the schema
 * (`loadAtlasModel`).
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { buildAtlas, type BuildAtlasResult } from "../../../scripts/build-atlas";
import { deriveSecretsFromVault } from "../../../scripts/check-derived-secrets";
import { validateCampaignFileV2 } from "@/atlas/content/schemaV2";
import { buildStagingRows } from "@/atlas/import/stagingState";
import { runBuildCli } from "../helpers/buildInProcess";
import { tinyOgg } from "../helpers/tinyOgg";
import { scanProject, WORLD, type ScanProject } from "./scanProject";

type Files = Record<string, string>;
const WORLD_FILE = "content/vale/_atlas/world.yaml";
const MAIN_FILE = "content/_atlas/campaigns/main.yaml";
const MAIN = "id: main\nname: Candle Walk\nnotes: vault\n";

const projects: ScanProject[] = [];
async function project(files: Files = {}) {
  // Without the locked secrets, which are slow to make and have their own tests in `scans-v2`.
  const tollhouse = note(
    "Tollhouse",
    { type: "settlement", visibility: "player" },
    "Carts stop here.",
  );
  const p = await scanProject({
    build: false,
    files: { "content/vale/tollhouse.md": tollhouse, ...files },
  });
  projects.push(p);
  return p;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const p of projects.splice(0)) p.remove();
});

const build = (root: string, how: { player?: boolean; strict?: boolean; campaign?: string } = {}) =>
  buildAtlas(root, { player: true, strict: true, campaign: "main", ...how });
/** Everything a build would write, as one text. */
const shipped = (r: BuildAtlasResult) => JSON.stringify([r.project, r.searchIndex]);

/** A note of the world: its `atlas:` block as JSON (which is YAML) and its text. */
const note = (title: string, atlas: Record<string, unknown>, body = "x") =>
  `---\ntitle: ${title}\natlas: ${JSON.stringify(atlas)}\n---\n${body}\n`;
/** The world with `lines` under the map's `key`. */
const worldWith = (key: "pins" | "regions" | "routes" | "sound", ...lines: string[]) => {
  const at = `    ${key}:\n`;
  expect(WORLD.split(at)).toHaveLength(2);
  return WORLD.replace(at, `${at}${lines.map((l) => `      - ${l}\n`).join("")}`);
};

const ALLY = "content/vale/miller.md";
const RING = "[[60, 120], [58, 140], [40, 140]]";

describe("a strict build refuses what would point players at a hidden note", () => {
  // Hidden notes of the project: Umberfell Pact (dm), Brae-Holm Rift (hidden).
  const relation = (visibility: string, target: string, own: string) => ({
    [ALLY]: note("Miller Osk", {
      visibility,
      relationships: [
        { entity: target, type: "sworn-to", visibility: own, label: "a vow" },
        { entity: "tollhouse", type: "neighbour", visibility: own },
      ],
    }),
  });
  const cases: [what: string, code: number, files: Files, named: string[], gone: string[]][] = [
    [
      "an unknown visibility on a note",
      3,
      { [ALLY]: note("Miller Osk", { visibility: "playr" }) },
      ["miller.md", "playr"],
      ["Miller Osk", "miller-osk"],
    ],
    [
      "a player note's tie to a dm note",
      5,
      relation("player", "oath-of-nine", "player"),
      ["miller-osk", "oath-of-nine"],
      ["oath-of-nine", "sworn-to", "a vow"],
    ],
    [
      "a rumor of a tie to a hidden note",
      5,
      relation("rumor", "brae-holm-rift", "rumor"),
      ["miller-osk", "brae-holm-rift"],
      ["brae-holm-rift", "sworn-to", "a vow"],
    ],
    [
      "an area linked to a dm note",
      6,
      {
        [WORLD_FILE]: worldWith(
          "regions",
          `{ id: ringfort, name: Ringfort, entityId: oath-of-nine, visibility: player, points: ${RING} }`,
        ),
      },
      ['region "ringfort"', "oath-of-nine"],
      ["ringfort", "Ringfort", "oath-of-nine"],
    ],
    [
      "a rumored area linked to a hidden note",
      6,
      {
        [WORLD_FILE]: worldWith(
          "regions",
          `{ id: ringfort, name: Ringfort, entityId: brae-holm-rift, visibility: rumor, points: ${RING} }`,
        ),
      },
      ['region "ringfort"', "brae-holm-rift"],
      ["ringfort", "Ringfort", "brae-holm-rift"],
    ],
    [
      "a route by way of a dm note",
      7,
      {
        [WORLD_FILE]: worldWith(
          "routes",
          "{ id: night-path, name: Night Path, visibility: player, waypoints: [{ entityId: tollhouse }, [20, 50], { entityId: oath-of-nine }] }",
        ).replace(
          "    pins:\n",
          "    pins:\n      - { note: oath-of-nine, x: 30, y: 50, visibility: player }\n",
        ),
      },
      ['route "night-path"', "oath-of-nine"],
      ["night-path", "Night Path", "oath-of-nine"],
    ],
    [
      "a route by way of a note that isn't there",
      7,
      {
        [WORLD_FILE]: worldWith(
          "routes",
          "{ id: night-path, name: Night Path, visibility: player, waypoints: [[10, 40], [20, 50], { entityId: nobody-yet }] }",
        ),
      },
      ['route "night-path"', "nobody-yet"],
      ["night-path", "Night Path", "nobody-yet"],
    ],
  ];

  it.each(cases)("%s: exit %i, and otherwise left out", async (_what, code, files, named, gone) => {
    const { root } = await project(files);
    const strict = await build(root);
    expect(strict.report.failure?.exitCode).toBe(code);
    for (const n of named) {
      expect(
        strict.report.warnings.some((w) => w.includes(n)),
        n,
      ).toBe(true);
    }
    // The preview builds without strict: it leaves the thing out, unnamed.
    const loose = await build(root, { strict: false });
    expect(loose.report.failure).toBeUndefined();
    for (const n of gone) expect(shipped(loose), n).not.toContain(n);
    // The rest of the note, map and world still ships.
    for (const n of ["Tollhouse", "Orchard", "Cart Track"]) expect(shipped(loose)).toContain(n);
  });

  // One per reason a note is hidden, and per way to write the link.
  const LINKS = {
    "a dm note": "Umberfell Pact",
    "in lower case with underscores": "umberfell_pact",
    "its alias, with dashes": "The-Quiet-Oath",
    "its heading": "Umberfell Pact#The Undercellar",
    "with a folder": "gallows-row/Umberfell Pact",
    "behind other words": "Umberfell Pact|the Undercellar men",
    "a hidden note": "Brae-Holm Rift",
    "a note with no visibility": "Corbel Marsh",
    "a note with publish: false": "Thessaly Vane",
    "a player note in _dm/": "Sorrel Undercroft",
    "a player note in _drafts/": "Ninth Stair",
    "a player note this campaign doesn't get": "Hazel Croft",
  };
  const targets = Object.values(LINKS);
  const linked = () =>
    project({
      [ALLY]: note("Miller Osk", { visibility: "rumor" }, targets.map((t) => `[[${t}]]`).join(" ")),
      "content/vale/hazel.md": note("Hazel Croft", { visibility: "player" }),
      [WORLD_FILE]: `${WORLD}notes:\n  hazel-croft: { basedOn: player, visibility: { main: dm, other: player } }\n`,
    });

  it("a link to a hidden note doesn't stop the build; the DM's report names each one", async () => {
    const strict = await build((await linked()).root);
    expect(strict.report.failure).toBeUndefined();
    expect(strict.report.crossRefLeaks).toBe(targets.length);
    const said = strict.report.warnings.join("\n");
    for (const t of targets) expect(said).toContain(`"${t.split("|")[0]}"`);
  });

  it("the words of a link to a hidden note never ship, however it is written", async () => {
    const { root } = await linked();
    const main = await build(root);
    expect(main.report.failure).toBeUndefined();
    const words = targets.flatMap((t) => t.split(/[#|/]/));
    // What ships includes the players' own build report.
    expect(words.filter((w) => shipped(main).toLowerCase().includes(w.toLowerCase()))).toEqual([]);
    expect(main.project.entities.map((e) => e.id)).toContain("miller-osk");
    // The other campaign gets Hazel Croft, so only that one link stays.
    const other = await build(root, { campaign: "other" });
    expect(shipped(other)).toContain("Hazel Croft");
    expect(other.report.crossRefLeaks).toBe(targets.length - 1);
  });
});

describe("a build that fails writes nothing and leaves the last one alone", () => {
  let p: ScanProject;
  beforeAll(async () => {
    p = await scanProject();
  }, 60_000);
  afterAll(() => p?.remove());

  const stores = () => {
    const at = path.join(p.root, ".atlas-campaigns");
    return Object.fromEntries(
      fs
        .readdirSync(at, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(e.parentPath, e.name))
        .map((f) => [path.relative(at, f), fs.readFileSync(f, "latin1")]),
    );
  };
  /** Build with `text` as the file `rel` (null: without it), and put it back. */
  async function buildWith(rel: string, text: string | null, args = ["--player"]) {
    const file = path.join(p.root, rel);
    const was = fs.existsSync(file) ? fs.readFileSync(file) : null;
    if (text === null) fs.rmSync(file);
    else fs.writeFileSync(file, text);
    try {
      const r = await runBuildCli([...args, "--config", p.config], p.root);
      return { status: r.status, said: `${r.stdout}\n${r.stderr}` };
    } finally {
      if (was) fs.writeFileSync(file, was);
      else fs.rmSync(file);
    }
  }

  const open = (text: string) => note("Miller Osk", { visibility: "player" }, text);
  const cases: [what: string, rel: string, text: string | null, says: RegExp][] = [
    ["a %% never closed", ALLY, open("Hello. %% he lies"), /miller\.md.*unbalanced/i],
    ["a :::dm never closed", ALLY, open("Hello.\n\n:::dm\nhe lies"), /miller\.md.*unbalanced/i],
    ["an HTML comment never closed", ALLY, open("Hello. <!-- he lies"), /miller\.md.*unbalanced/i],
    [
      "two notes with one id",
      ALLY,
      note("Other", { id: "tollhouse", visibility: "player" }),
      /duplicate slug "tollhouse"/,
    ],
    ["a map picture that isn't there", "content/vale/_atlas/images/vale.png", null, /vale\.png/],
    [
      "a world.yaml in a code fence",
      WORLD_FILE,
      `\`\`\`yaml\n${WORLD}\`\`\`\n`,
      /world\.yaml.*code fences/,
    ],
    [
      "a map picture cut in tiles, which fog can't cover",
      WORLD_FILE,
      WORLD.replace(
        "src: images/vale.png,",
        'src: images/vale.png, tileSrc: "tiles/{z}/{x}/{y}.png",',
      ),
      /tiled/,
    ],
    [
      "a picture from the web on a map with fog",
      WORLD_FILE,
      WORLD.replace("src: images/vale.png,", 'src: "https://example.com/vale.png",'),
      /must be a local file/,
    ],
    [
      "a fog corner that isn't a number",
      MAIN_FILE,
      `${MAIN}maps:\n  vale-map: { state: fogged, reveals: [[[0, 0], [100, "x"], [100, 100]]] }\n`,
      /main\.yaml/,
    ],
    [
      "a fog edge softer than the build can blur",
      MAIN_FILE,
      `${MAIN}maps:\n  vale-map: { state: fogged, reveals: [[[0, 0], [99, 0], [99, 99]]], featherPx: 5000 }\n`,
      /featherPx 5000/,
    ],
    [
      "a map's fog given twice",
      MAIN_FILE,
      `${MAIN}maps:\n  vale-map: { state: fogged, reveals: [] }\n  vale-map: { state: open }\n`,
      /main\.yaml/,
    ],
  ];
  it.each(cases)("%s", async (_what, rel, text, says) => {
    const before = stores();
    expect(Object.keys(before).length).toBeGreaterThan(8);
    const r = await buildWith(rel, text);
    expect(r.status, r.said).toBe(1);
    expect(r.said).toMatch(says);
    expect(stores()).toEqual(before);
  });

  it("a %% never closed also stops the DM's own build", async () => {
    expect((await buildWith(ALLY, cases[0][2], [])).status).toBe(1);
    expect(fs.existsSync(path.join(p.root, ".local-atlas"))).toBe(false);
  });

  // A note whose head can't be read would lose its name, and no link to it would be redacted.
  it("a note whose frontmatter can't be read, in any folder", async () => {
    const before = stores();
    const broken = {
      "words after the opening fence": "---x\ntitle: A\n---\nbody\n",
      "a language after the opening fence": "---yaml\ntitle: A\n---\nbody\n",
      "no closing fence": "---\ntitle: A\natlas:\n  visibility: dm\n",
      "words after the closing fence": "---\ntitle: A\n---x: 1\nbody\n",
      "broken YAML": "---\ntitle: [A\n---\nbody\n",
    };
    const built: string[] = [];
    for (const folder of ["", "_dm/", "_drafts/"]) {
      for (const [what, raw] of Object.entries(broken)) {
        const r = await buildWith(`content/vale/${folder}bad.md`, raw);
        if (r.status !== 1 || !r.said.includes(`${folder}bad.md`)) built.push(`${folder} ${what}`);
      }
    }
    expect(built).toEqual([]);
    expect(stores()).toEqual(before);
  });

  // The build itself must stop, not only the function that finds them (R-70).
  it("a world's notes: entry that matches no note: exit 11, and it is named", async () => {
    const before = stores();
    const r = await buildWith(
      WORLD_FILE,
      `${WORLD}notes:\n  ghost-ford: { visibility: player, basedOn: player }\n`,
    );
    expect(r.status, r.said).toBe(11);
    expect(r.said).toContain('"ghost-ford" matches no note');
    expect(stores()).toEqual(before);
  });

  it("the DM's build goes to its own folder, never into the players' stores", async () => {
    const before = stores();
    const r = await buildWith(ALLY, open("Hello."), []);
    expect(r.status, r.said).toBe(0);
    expect(fs.readFileSync(path.join(p.root, ".local-atlas/atlas.json"), "utf8")).toContain(
      "Umberfell Pact",
    );
    expect(stores()).toEqual(before);
    fs.rmSync(path.join(p.root, ".local-atlas"), { recursive: true });
  });
});

describe("two sound areas with one id", () => {
  // A DM area beside a players' one with its id: neither can be told from the other.
  const area = (visibility: string, points: string, file: string) =>
    `{ id: twin, name: Twin, visibility: ${visibility}, points: ${points}, bed: { src: audio/${file}.ogg } }`;

  it("stop a strict build (exit 22), and otherwise neither ships", async () => {
    const { root } = await project({
      [WORLD_FILE]: worldWith(
        "sound",
        area("player", "[[41, 121], [59, 121], [59, 139]]", "bees"),
        area("dm", "[[43, 123], [57, 123], [57, 137]]", "dm-only"),
      ),
    });
    const bytes = tinyOgg("dm-only");
    fs.writeFileSync(path.join(root, "content/vale/_atlas/audio/dm-only.ogg"), bytes);
    expect((await build(root)).report.failure?.exitCode).toBe(22);
    const loose = await build(root, { strict: false });
    expect(loose.report.failure).toBeUndefined();
    expect(loose.project.maps[0].soundscape?.areas).toHaveLength(2);
    for (const n of ["[41,121]", "[43,123]", "twin", "Twin"]) {
      expect(shipped(loose), n).not.toContain(n);
    }
    expect([...loose.store!.files.values()].some((f) => Buffer.from(f).equals(bytes))).toBe(false);
  });
});

describe("a fog shape the campaign file gives wrongly", () => {
  const triangle = (third: unknown) => [[[0, 0], [100, 0], third]];
  const BAD: [what: string, fog: Record<string, unknown>][] = [
    ["no list", { reveals: "nope" }],
    ["a shape that is no list", { reveals: ["nope"] }],
    ["a coordinate in quotes", { reveals: triangle([100, "100"]) }],
    ["a coordinate that is no number", { reveals: triangle([100, Number.NaN]) }],
    ["an endless coordinate", { reveals: triangle([100, Number.POSITIVE_INFINITY]) }],
    ["a point with three coordinates", { reveals: triangle([100, 100, 1]) }],
    [
      "two points",
      {
        reveals: [
          [
            [0, 0],
            [100, 100],
          ],
        ],
      },
    ],
    ["only two different points", { reveals: triangle([0, 0]) }],
    ["all points on one line", { reveals: triangle([50, 0]) }],
    ["a soft edge below nothing", { featherPx: -1 }],
    ["a soft edge in words", { featherPx: "wide" }],
  ];

  // Any such error fails the build: see "a fog corner that isn't a number".
  it.each(BAD)("%s is an error, as a reveal or a conceal", (_what, fog) => {
    const { reveals, ...rest } = fog;
    for (const map of reveals === undefined ? [rest] : [{ reveals }, { conceals: reveals }]) {
      const file = { id: "main", name: "Main", maps: { m: { state: "fogged", ...map } } };
      expect(validateCampaignFileV2(file).ok, JSON.stringify(map)).toBe(false);
    }
  });
});

describe("what a note ships", () => {
  it("a link to a note nobody has written: its words, as plain text, and a warning", async () => {
    const { root } = await project({
      [ALLY]: note("Miller Osk", { visibility: "player" }, "He fears the [[Weir Wife]]."),
    });
    const r = await build(root);
    expect(r.report.failure).toBeUndefined();
    const osk = r.project.entities.find((e) => e.id === "miller-osk")!;
    expect(osk.bodyHtml).toBe("<p>He fears the Weir Wife.</p>\n");
    expect(r.report.unresolvedLinks).toBe(1);
    // The search row holds the text once, as written, not a second time in small letters.
    const row = r.searchIndex.find((e) => e.id === "miller-osk")!;
    expect(row.bodyText).toBe("He fears the Weir Wife.");
    expect(row).not.toHaveProperty("body");
  });

  it("nothing the DM wrote for himself, in any field; the DM's build keeps it", async () => {
    const { root } = await project({
      "content/vale/_atlas/world.yaml": `${WORLD}import:\n  folders: { npc: SENTINEL-folder }\n  defaultFolder: imports\n`,
      [ALLY]: `---
title: Miller Osk
aliases: [Miller Osk, Old Osk]
tags: [npc, stub, FACTION, miller]
cr: SENTINEL-frontmatter
atlas:
  visibility: player
  summary: Grinds barley. %% SENTINEL-summary %%
  profile:
    player: { known_for: "Barley %% SENTINEL-known %%" }
    dm: { goal: SENTINEL-goal }
  relationships:
    - { entity: tollhouse, type: neighbour, visibility: player, label: "Old friends %% SENTINEL-label %%" }
    - { entity: tollhouse, type: SENTINEL-tie, visibility: dm }
---
He waves. %% SENTINEL-inline %%

:::dm
SENTINEL-block
:::

<!-- SENTINEL-comment -->

He leaves.
`,
    });
    const player = await build(root);
    expect(player.report.failure).toBeUndefined();
    const text = shipped(player);
    expect(text.match(/SENTINEL-\w+/g) ?? []).toEqual([]);
    expect(text).not.toMatch(/miller\.md|_drafts|_dm\//);
    const osk = player.project.entities.find((e) => e.id === "miller-osk")!;
    expect(osk).toMatchObject({ tags: ["miller"], aliases: ["Old Osk"] });
    expect(osk.relationships).toHaveLength(1);
    for (const kept of ["Grinds barley.", "Barley", "Old friends", "He waves.", "He leaves."]) {
      expect(text).toContain(kept);
    }
    // The DM's build has it all, so it was there to leave out, and says what it left out and why.
    const dm = await build(root, { player: false, strict: false, campaign: undefined });
    expect(new Set(shipped(dm).match(/SENTINEL-\w+/g)).size).toBe(10);
    expect(dm.project.buildReport?.excludedPaths).toEqual([
      "README.md",
      "vale/_dm/tagged-player.md",
      "vale/_drafts/ninth-stair.md",
    ]);
    expect(player.project).not.toHaveProperty("buildReport");
  });

  it("a rumor ships whole: the note, its pin, its search row and its ties", async () => {
    const { root } = await project({
      [ALLY]: note("Miller Osk", {
        visibility: "rumor",
        relationships: [{ entity: "tollhouse", type: "neighbour", visibility: "rumor" }],
      }),
      [WORLD_FILE]: worldWith("pins", "{ note: miller-osk, x: 30, y: 50, visibility: rumor }"),
    });
    const { project: atlas, searchIndex, report } = await build(root);
    expect(report.failure).toBeUndefined();
    expect(atlas.entities.find((e) => e.id === "miller-osk")).toMatchObject({
      visibility: "rumor",
      relationships: [{ entity: "tollhouse", visibility: "rumor" }],
    });
    expect(atlas.placements.map((x) => x.entityId)).toContain("miller-osk");
    expect(searchIndex.map((x) => x.id)).toContain("miller-osk");
  });

  it("its date as it is shown, and no year when it can't be read", async () => {
    const { root } = await project({
      [ALLY]: note("Mill Fire", { visibility: "player", date: "1247-03-15" }),
      "content/vale/flood.md": note("The Flood", {
        visibility: "player",
        date: "Year of the Flood",
        dateValue: 500,
      }),
    });
    const r = await build(root);
    const [fire, flood] = ["mill-fire", "the-flood"].map((id) =>
      r.project.entities.find((e) => e.id === id)!,
    );
    expect(fire).toMatchObject({ dateLabel: "1247, month 3, day 15", dateYear: 1247 });
    expect(flood).toMatchObject({ dateLabel: "Year of the Flood", dateValue: 500 });
    expect(flood.dateYear).toBeUndefined();
    expect(shipped(r)).not.toContain("dateRaw");
    expect(r.searchIndex.find((e) => e.id === "mill-fire")?.dateLabel).toBe(fire.dateLabel);
  });
});

describe("which notes are hidden", () => {
  // The build, the scan of its output and Sync must read a note's secrecy the same way.
  const NOTES: [what: string, file: string, head: string, id: string, visibility: string][] = [
    ["no frontmatter at all", "bare-note.md", "", "bare-note", "dm"],
    ["no visibility", "npcs/corven.md", "---\ntype: npc\n---\n", "corven", "dm"],
    [
      "an invalid one beside publish: true",
      "mirelle.md",
      "---\natlas: { visibility: plyer, publish: true }\n---\n",
      "mirelle",
      "dm",
    ],
    ["a visibility outside atlas:", "wick.md", "---\nvisibility: player\n---\n", "wick", "dm"],
    ["hidden", "tarn.md", "---\natlas: { visibility: hidden }\n---\n", "tarn", "hidden"],
    [
      "publish: false on a player note",
      "odette.md",
      "---\natlas: { visibility: player, publish: false }\n---\n",
      "odette",
      "player",
    ],
    [
      "publish: true alone",
      "legacy.md",
      "---\natlas: { publish: true }\n---\n",
      "legacy",
      "player",
    ],
    [
      "a spaced file name, tagged player",
      "Isle de Marque.md",
      "---\natlas: { visibility: player }\n---\n",
      "isle-de-marque",
      "player",
    ],
    [
      "rumor",
      "sundering.md",
      "---\ntitle: The Sundering\natlas: { visibility: rumor }\n---\n",
      "the-sundering",
      "rumor",
    ],
  ];
  const SHIP = ["legacy", "isle-de-marque", "the-sundering"];

  it("is the same to the player build, the DM's build, the derived-secrets scan and Sync", async () => {
    const files = Object.fromEntries(
      NOTES.map(([, f, head]) => [`content/vale/${f}`, `${head}Text.\n`]),
    );
    const pins = NOTES.map(
      ([, , , id], i) => `{ note: ${id}, x: ${10 + i}, y: 50, visibility: player }`,
    );
    const p = await project({ ...files, [WORLD_FILE]: worldWith("pins", ...pins) });
    const player = await build(p.root, { strict: false });
    expect(player.report.failure).toBeUndefined();
    const dm = await build(p.root, { player: false, strict: false, campaign: undefined });
    const guarded = new Set(deriveSecretsFromVault(p.config).map((s) => s.name.toLowerCase()));
    const own = (ids: string[]) => ids.filter((id) => NOTES.some((n) => n[3] === id)).sort();
    expect(own(player.project.entities.map((e) => e.id))).toEqual([...SHIP].sort());
    expect(own(player.project.placements.map((x) => x.entityId))).toEqual([...SHIP].sort());
    expect(own(player.searchIndex.map((x) => x.id))).toEqual([...SHIP].sort());
    for (const [what, file, , id, visibility] of NOTES) {
      expect(dm.project.entities.find((e) => e.id === id)?.visibility, what).toBe(visibility);
      expect(guarded.has(id), what).toBe(!SHIP.includes(id));
      const [row] = buildStagingRows(
        [{ filename: path.basename(file), raw: files[`content/vale/${file}`] }],
        {
          worldId: "vale",
          importConfig: { folders: {}, defaultFolder: "imports" },
          allowedFolders: new Set(["imports"]),
          existingById: new Map(),
          existingPaths: new Set(),
        },
      );
      expect(row.resolvedId, what).toBe(id);
      const seen = row.resolvedVisibility === "player" || row.resolvedVisibility === "rumor";
      expect(seen, what).toBe(SHIP.includes(id));
    }
  });

  it.each(["atlas.config.json", "atlas.next.config.json"])(
    "every folder %s leaves out stays out, whatever its notes say",
    async (config) => {
      const { exclude } = JSON.parse(fs.readFileSync(path.resolve(config), "utf8")) as {
        exclude: string[];
      };
      const folders = ["_dm", "_drafts", "archive", "deprecated"];
      const p = await project(
        Object.fromEntries(
          folders.map((f) => [
            `content/vale/${f}/old.md`,
            note(`Old ${f}`, { visibility: "player" }, "SENTINEL"),
          ]),
        ),
      );
      const own = JSON.parse(fs.readFileSync(p.config, "utf8"));
      fs.writeFileSync(p.config, JSON.stringify({ ...own, exclude }));
      for (const player of [true, false]) {
        const r = await build(p.root, {
          player,
          strict: false,
          campaign: player ? "main" : undefined,
        });
        expect(r.report.failure).toBeUndefined();
        expect(JSON.stringify(r.project.entities)).not.toContain("SENTINEL");
      }
    },
  );
});

describe("a pin for players whose note is hidden", () => {
  // The pin says player and lies in the open: only its note holds it back. Two checks do so, the
  // resolver and the build itself: this turns red when both are gone, the editor tests for the first.
  it("doesn't ship, and neither does a route that stops at it", async () => {
    const world = worldWith(
      "pins",
      "{ note: oath-of-nine, x: 31, y: 91, visibility: player }",
      "{ note: brae-holm-rift, x: 32, y: 92, visibility: player }",
    ).replace(
      "    routes:\n",
      "    routes:\n      - { id: rift-road, name: Rift Road, visibility: player, " +
        "waypoints: [[10, 40], [20, 45], { entityId: brae-holm-rift }] }\n" +
        "      - { id: toll-road, name: Toll Road, visibility: player, " +
        "waypoints: [[10, 40], { entityId: tollhouse }] }\n",
    );
    const { root } = await project({ [WORLD_FILE]: world });
    const r = await build(root, { campaign: "other", strict: false });
    expect(r.project.placements.map((x) => x.entityId)).toEqual(["tollhouse"]);
    expect(r.project.maps[0].routes?.map((x) => x.id).sort()).toEqual(["cart-track", "toll-road"]);
    const text = shipped(r);
    for (const gone of ["oath-of-nine", "brae-holm-rift", "Rift Road"])
      expect(text).not.toContain(gone);
  });
});

describe("a fog shape drawn inside a lit area", () => {
  // The project's: x 20-30, y 100-110, only in `main`.
  const world = worldWith("pins", "{ note: miller-osk, x: 25, y: 105, visibility: player }")
    .replace(
      "    regions:\n",
      "    regions:\n      - { id: pond, name: Fog Pond, visibility: player, points: [[10, 90], [40, 90], [40, 120], [10, 120]] }\n",
    )
    .replace(
      "    routes:\n",
      "    routes:\n      - { id: fog-ford, name: Fog Ford, visibility: player, waypoints: [[10, 105], [40, 105]] }\n",
    )
    .replace(
      "    sound:\n",
      "    sound:\n      - { id: frogs, name: Frogs, visibility: player, points: [[22, 102], [28, 102], [28, 108]], bed: { src: audio/bees.ogg } }\n",
    );
  const files = { [WORLD_FILE]: world, [ALLY]: note("Miller Osk", { visibility: "player" }) };

  it("takes the pin, area, route and sound under it along, in that campaign only", async () => {
    const { root } = await project(files);
    const items = async (campaign: string) => {
      const { project: atlas, report } = await build(root, { campaign });
      expect(report.failure).toBeUndefined();
      const [map] = atlas.maps;
      return {
        pins: atlas.placements.map((x) => x.entityId).sort(),
        regions: map.regions?.map((x) => x.id).sort(),
        routes: map.routes?.map((x) => x.id).sort(),
        sounds: map.soundscape?.areas?.length,
      };
    };
    expect(await items("main")).toEqual({
      pins: ["tollhouse"],
      regions: ["orchard"],
      routes: ["cart-track"],
      sounds: 2,
    });
    expect(await items("other")).toEqual({
      pins: ["miller-osk", "tollhouse"],
      regions: ["orchard", "pond"],
      routes: ["cart-track", "fog-ford"],
      sounds: 3,
    });
  });

  it("fog between two lit strips hides what spans it, though every corner is lit", async () => {
    // The project's: lit x 0-60 and x 140-200 below y 20, so the middle is fog.
    const span = "[[40, 130], [160, 130], [160, 150]]";
    const world = worldWith("pins", "{ note: miller-osk, x: 100, y: 130, visibility: player }")
      .replace(
        "    regions:\n",
        `    regions:\n      - { id: gap-wood, name: Gap Wood, visibility: player, points: ${span} }\n`,
      )
      .replace(
        "    routes:\n",
        "    routes:\n      - { id: gap-road, name: Gap Road, visibility: player, waypoints: [[40, 130], [160, 130]] }\n",
      )
      .replace(
        "    sound:\n",
        `    sound:\n      - { id: wind, name: Wind, visibility: player, points: ${span}, bed: { src: audio/bees.ogg } }\n      - { id: owls, regionId: gap-wood, bed: { src: audio/bees.ogg } }\n`,
      );
    const { root } = await project({ ...files, [WORLD_FILE]: world });
    const main = await build(root);
    expect(main.report.failure).toBeUndefined();
    for (const n of ["miller-osk", "gap-wood", "gap-road", "[40,130]"]) {
      expect(JSON.stringify([main.project.maps, main.project.placements]), n).not.toContain(n);
    }
    // Orchard's and the sound of its own: not Wind, nor the one that rides on Gap Wood.
    expect(main.project.maps[0].soundscape?.areas).toHaveLength(2);
    const other = await build(root, { campaign: "other" });
    expect(other.project.maps[0].soundscape?.areas).toHaveLength(4);
    for (const n of ["miller-osk", "gap-wood", "gap-road"]) expect(shipped(other)).toContain(n);
  });

  it("is painted into the picture that ships", async () => {
    const { root } = await project();
    const r = await build(root);
    const src = r.project.maps[0].layers[0].src.replace(/^atlas\//, "");
    const { data, info } = await sharp(r.store!.files.get(src)!)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    expect([alpha(25, 105), alpha(100, 100), alpha(10, 5)]).toEqual([0, 0, 0]);
    expect([alpha(40, 60), alpha(45, 105), alpha(170, 100)]).toEqual([255, 255, 255]);
  });
});
