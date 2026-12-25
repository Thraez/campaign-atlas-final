// @vitest-environment node
/**
 * R-100: the way back from schema v2 after ordinary edits, on the migrated
 * fixture. Players of the v1 copy get what players of the v2 atlas got, and
 * nothing v2 hides comes out: each way it could has its own test.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { readNote } from "../../../src/atlas/content/readNote";
import { buildAtlas } from "../../build-atlas";
import { checkMigrationDown, planDown, readConfig } from "./checkMigration";
import { MigrationRefused, planMigrateUp, writeMigration, writeToPublic } from "./migrateV2";

const FIXTURE = path.resolve(__dirname, "../../../src/test/fixtures/migrate-v2-site");
const CONFIG = { configPath: "atlas.config.json" };
const temps: string[] = [];
afterAll(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true });
});

/** The fixture on schema v2, with its `public/`. */
function v2Project(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-down-test-"));
  temps.push(d);
  fs.cpSync(path.join(FIXTURE, "public"), path.join(d, "public"), { recursive: true });
  fs.copyFileSync(path.join(FIXTURE, "atlas.config.json"), path.join(d, "atlas.config.json"));
  const plan = planMigrateUp({
    contentRoot: path.join(FIXTURE, "content"),
    config: readConfig(path.join(FIXTURE, "atlas.config.json")),
    root: FIXTURE,
    publicDir: path.join(FIXTURE, "public"),
  });
  writeMigration(plan, path.join(d, "content"), path.join(FIXTURE, "content"));
  return d;
}

const vale = (d: string, rel: string) => path.join(d, "content/vale", rel);

function editWorld(d: string, edit: (w: any) => void): void {
  const file = vale(d, "_atlas/world.yaml");
  const w = yaml.load(fs.readFileSync(file, "utf8"));
  edit(w);
  fs.writeFileSync(file, yaml.dump(w, { lineWidth: -1 }));
}

/** No line break at the end: writing the note again must not add one. */
const note = (d: string, id: string, atlas: string, body: string) =>
  fs.writeFileSync(vale(d, `lore/${id}.md`), `---\ntitle: ${id}\natlas:\n${atlas}---\n\n${body}`);

const pinsOf = (w: any) => w.maps.find((m: any) => m.id === "vale").pins as any[];

async function picture(d: string, rel: string, color: string): Promise<void> {
  const img = sharp({ create: { width: 6, height: 4, channels: 3, background: color } });
  const bytes = await img.withExif({ IFD0: { ImageDescription: "taken at home" } }).webp();
  fs.mkdirSync(path.dirname(vale(d, `_atlas/${rel}`)), { recursive: true });
  fs.writeFileSync(vale(d, `_atlas/${rel}`), await bytes.toBuffer());
}

/** Down as the command does it, then what a player of the v1 copy gets, as text. */
async function wayBack(d: string) {
  const r = await checkMigrationDown({ root: d, ...CONFIG });
  expect(r).toMatchObject({ failures: [], player: [], ok: true });
  const v1 = path.join(d, "v1");
  writeMigration(r.plan, path.join(v1, "content"), path.join(d, "content"));
  writeToPublic(r.plan, path.join(d, "public"));
  fs.cpSync(path.join(d, "public"), path.join(v1, "public"), { recursive: true });
  fs.copyFileSync(path.join(d, "atlas.config.json"), path.join(v1, "atlas.config.json"));
  const { project, searchIndex, report } = await buildAtlas(v1, { player: true, strict: true });
  expect(report.failure).toBeUndefined();
  return {
    project,
    searchIndex,
    players: JSON.stringify([project, searchIndex]),
    warnings: r.warnings.join("\n"),
    text: (rel: string) => r.plan.files.get(`vale/${rel}`)!.toString("utf8"),
    inPublic: (rel: string) => fs.existsSync(path.join(d, "public/atlas/assets", rel)),
  };
}

describe("the way back, after ordinary edits", () => {
  it("gives v1 players the same atlas with the five edits of R-100 made", async () => {
    const d = v2Project();
    await picture(d, "images/pier.webp", "teal");
    await picture(d, "images/sail.webp", "olive");
    // 1 and 5: pictures only the world's folder has, in a text and chosen in the editor.
    const long = "Boats come in with the tide. ".repeat(20);
    note(
      d,
      "pier",
      '  visibility: player\n  images: ["images/sail.webp"]\n',
      `![[pier.webp]] ${long}`,
    );
    // 2: a link to a hidden note.
    note(d, "gossip", "  visibility: player\n", "Some fear [[Vampire Lord|the old count]] here.");
    editWorld(d, (w) => {
      // 3: the hidden note's pin is set to players.
      pinsOf(w).find((p) => p.note === "vampire-lord").visibility = { main: "player" };
      // 4: choices for a note: a picture and a map here, hidden below.
      w.notes = {
        watchtower: {
          visibility: { main: "player" },
          basedOn: "player",
          belongsTo: ["vale"],
          picture: "images/sail.webp",
        },
        "old-mill": { visibility: "dm", basedOn: "player" },
      };
      w.assetCredits = { "images/pier.webp": { credit: "A Painter", enabled: true } };
      // Accepted: v1 has no pin that opens a map.
      pinsOf(w).find((p) => p.note === "harbor").opensMap = "depths";
    });

    const back = await wayBack(d);
    const of = (id: string) => back.project.entities.find((e) => e.id === id)!;
    expect(of("pier").images).toEqual(["atlas/assets/images/sail.webp"]);
    expect(of("watchtower").images).toEqual(["atlas/assets/images/sail.webp"]);
    expect(of("gossip").body).toContain("Some fear … here.");
    expect(back.searchIndex.find((e) => e.id === "pier")!.bodyText).not.toMatch(/webp/);
    expect(back.players).toContain("A Painter");
    expect(back.inPublic("images/pier.webp")).toBe(true);
    expect(back.players).not.toMatch(/vampire|old count|old mill|old-mill/i);
    expect(back.warnings).toMatch(/pin of note "vampire-lord" is set to "player" but its note/);
    expect(back.warnings).toMatch(/gossip\.md: the link to "Vampire Lord" is taken out/);
    expect(back.warnings).toMatch(/old-mill\.md: players don't get this note/);
    expect(back.warnings).toMatch(/watchtower\.md: belongs to the map\(s\) vale; dropped/);
  }, 180_000);
});

describe("what v2 hides stays hidden", () => {
  const plan = async (d: string) => {
    const r = await planDown({ root: d, ...CONFIG });
    return { ...r, warnings: r.plan.warnings.join("\n") };
  };

  it("a note its choices hide, or whose choices are out of date, is dm in v1", async () => {
    const d = v2Project();
    editWorld(d, (w) => {
      w.notes = {
        "old-mill": { visibility: { main: "dm" }, basedOn: "player" },
        "market-rumour": { visibility: { main: "rumor" }, basedOn: "player" },
      };
    });
    const r = await plan(d);
    for (const rel of ["places/old-mill.md", "lore/market-rumour.md"]) {
      const text = r.plan.files.get(`vale/${rel}`)!.toString("utf8");
      expect(readNote(text, rel).isSecret, rel).toBe(true);
      expect(r.warnings).toContain(`${rel}: players don't get this note`);
    }
  }, 180_000);

  it("a link to a hidden area goes too, and one in a DM-only part stays", async () => {
    const d = v2Project();
    note(d, "gossip", "  visibility: player\n", "Near [[Lair]].\n\n%%dm\nSee [[Lair]].\n%%");
    const r = await plan(d);
    const text = r.plan.files.get("vale/lore/gossip.md")!.toString("utf8");
    expect(text).toContain("Near ….\n\n%%dm\nSee [[Lair]].\n%%");
  }, 180_000);

  it("a picture only the DM sees isn't put in public/, nor is its credit in v1", async () => {
    const d = v2Project();
    for (const [name, color] of [
      ["pier", "teal"],
      ["trapdoor", "maroon"],
      ["ritual", "gray"],
      ["mask", "navy"],
    ]) {
      await picture(d, `images/${name}.webp`, color);
    }
    note(d, "pier", "  visibility: player\n", "![[pier.webp]]\n\n%%dm\n![[trapdoor.webp]]\n%%");
    note(d, "rite", "  visibility: dm\n", "![[ritual.webp]]");
    note(d, "masque", '  visibility: player\n  images: ["images/mask.webp"]\n', "A ball.");
    const by = { credit: "A Painter", enabled: true };
    editWorld(d, (w) => {
      w.notes = { masque: { visibility: "dm", basedOn: "player" } };
      w.assetCredits = Object.fromEntries(
        ["pier", "trapdoor", "ritual", "mask"].map((n) => [`images/${n}.webp`, by]),
      );
    });
    const back = await wayBack(d);
    expect(back.inPublic("images/pier.webp")).toBe(true);
    for (const name of ["trapdoor", "ritual", "mask"]) {
      expect(back.inPublic(`images/${name}.webp`), name).toBe(false);
      expect(back.warnings).toContain(`"images/${name}.webp" is for you only`);
      expect(back.warnings).toContain(`the credit of "images/${name}.webp" is left out`);
    }
    expect(back.players).not.toMatch(/trapdoor|ritual|mask/);
  }, 180_000);

  it("a copied picture loses what the camera wrote in it", async () => {
    const d = v2Project();
    await picture(d, "images/pier.webp", "teal");
    note(d, "pier", "  visibility: player\n", "![[pier.webp]]");
    const { plan: p } = await planDown({ root: d, ...CONFIG });
    expect(p.toPublic).toEqual(["atlas/assets/images/pier.webp"]);
    const meta = await sharp(p.publicAssets.get(p.toPublic[0])).metadata();
    expect(meta.exif).toBeUndefined();
  }, 180_000);

  it("a hidden name written as plain words still refuses", async () => {
    const d = v2Project();
    note(d, "gossip", "  visibility: player\n", "[[Vampire Lord]] is near. The Vampire Lord!");
    const r = await checkMigrationDown({ root: d, ...CONFIG });
    expect(r.ok).toBe(false);
    expect(r.failures.join("\n")).toMatch(/v2 player build.*would ship[^]*Vampire Lord/);
    expect(r.failures).toContain(
      'note "gossip" says "Vampire Lord", which players may not read: take it out first',
    );
  }, 180_000);

  it("a hidden note shown inside another refuses, and names both", async () => {
    const d = v2Project();
    note(d, "gossip", "  visibility: player\n", "![[Vampire Lord]]");
    const refused = await planDown({ root: d, ...CONFIG }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(MigrationRefused);
    expect((refused as MigrationRefused).message).toMatch(/gossip\.md: shows "Vampire Lord"/);
  }, 180_000);

  it("a picture named after something hidden refuses, however the name is written", async () => {
    const d = v2Project();
    await picture(d, "images/the_vampire_lord.webp", "teal");
    await picture(d, "images/old-mill.webp", "olive");
    note(d, "duke", "  visibility: player\n", "![[the_vampire_lord.webp]] A kind man.");
    note(d, "baker", '  visibility: player\n  images: ["images/old-mill.webp"]\n', "Bread.");
    // One is hidden by its own setting, the other by the choice made for it.
    editWorld(d, (w) => {
      w.notes = { "old-mill": { visibility: { main: "dm" }, basedOn: "player" } };
    });
    const r = await checkMigrationDown({ root: d, ...CONFIG });
    expect(r.ok).toBe(false);
    const said = r.failures.join("\n");
    expect(said).toMatch(/"the_vampire_lord\.webp" \(in "duke"\) has "vampire lord"/i);
    expect(said).toMatch(/"old-mill\.webp" \(in "baker"\) has "old mill"/i);
  }, 180_000);

  it("lists the file names players will see, and none that only the DM sees", async () => {
    const d = v2Project();
    await picture(d, "images/duke-is-the-murderer.webp", "teal");
    await picture(d, "images/trapdoor.webp", "maroon");
    note(
      d,
      "duke",
      "  visibility: player\n",
      "![[duke-is-the-murderer.webp]]\n\n%%dm\n![[trapdoor.webp]]\n%%",
    );
    const r = await checkMigrationDown({ root: d, ...CONFIG });
    expect(r).toMatchObject({ failures: [], ok: true });
    const lines = r.warnings.filter((w) => w.startsWith("players will see"));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/new file names.*: duke-is-the-murderer\.webp$/);
    expect(lines[1]).toMatch(/already in public\/: .*vale-base\.png/);
    expect(lines.join()).not.toContain("trapdoor");
  }, 180_000);

  it("an area, a route or a tie that leads to a hidden note is named", async () => {
    const hide = { visibility: { main: "dm" }, basedOn: "player" };
    const failures = async (edit: (w: any) => void, d = v2Project()) => {
      editWorld(d, edit);
      const r = await checkMigrationDown({ root: d, ...CONFIG });
      expect(r.ok).toBe(false);
      return r.failures.join("\n");
    };
    const area = await failures((w) => (w.notes = { harbor: hide }));
    expect(area).toMatch(/region "harbor-ward".*"harbor"/);
    expect(area).toContain("take the hidden note out of these first");
    expect(await failures((w) => (w.notes = { watchtower: hide }))).toMatch(
      /route "harbor-road".*"watchtower"/,
    );
    const d = v2Project();
    note(
      d,
      "duke",
      "  visibility: player\n  relationships:\n" +
        "    - { entity: vampire-lord, type: ally, visibility: player }\n",
      "A kind man.",
    );
    expect(await failures(() => {}, d)).toMatch(/entity "duke": relationship.*"vampire-lord"/);
  }, 180_000);

  it("a link to something hidden in a pin's name is named with its pin", async () => {
    const d = v2Project();
    editWorld(d, (w) => {
      pinsOf(w).find((p) => p.note === "harbor").label = "Home of [[Vampire Lord]]";
    });
    const r = await checkMigrationDown({ root: d, ...CONFIG });
    expect(r.ok).toBe(false);
    expect(r.warnings.join("\n")).toMatch(
      /pin of note "harbor" .*its name has a link to "Vampire Lord"/,
    );
  }, 180_000);
});
