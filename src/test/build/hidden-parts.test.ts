// @vitest-environment node
/**
 * R-118: `%%` parts of invented notes that the DM ticked, in strict v2 player builds with two
 * campaigns. What was ticked is there, nothing else is, in any file, and the scans agree.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { run as checkPlayerSecrets } from "../../../scripts/check-player-secrets";
import { run as checkVaultContent } from "../../../scripts/check-vault-content";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { explainScan } from "../../../scripts/atlas/editor-publish/explain";
import { publishWarnings } from "../../../scripts/atlas/editor-publish/warnings";
import { hiddenParts, type PartFor } from "@/atlas/content/hiddenParts";
import { readNote } from "@/atlas/content/readNote";
import type { Entity } from "@/atlas/content/schema";
import { characterKeysPath } from "@/atlas/secrets/characterKeysFile";
import { decryptSecret } from "@/atlas/secrets/secretCrypto";

const KEY = "invented-key-ada-7c1e";
const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
const GILDA = "quessaly/npcs/gilda-moth.md";
const NINTH = "quessaly/lore/the-ninth-lantern.md";

let root: string;
const disk = (rel: string) => path.join(root, "content-next", rel);
const store = (campaign: string) => path.join(root, ".atlas-campaigns", campaign, "atlas");
const text = (...parts: string[]) =>
  `---\ntitle: Haskel Thimbleby\natlas:\n  type: npc\n  visibility: player\n---\n\nHe walks the dikes.\n\n${parts.join("\n\n")}\n`;

const hosting = (value: "public" | "private") =>
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({
      ...JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8")),
      hosting: value,
    }),
  );
const world = () =>
  yaml.load(fs.readFileSync(disk("quessaly/_atlas/world.yaml"), "utf8")) as object;
/** What the DM ticked: by note file, the words a part holds and who gets it. */
function tick(...choices: [file: string, words: string, to: PartFor][]) {
  const hidden: Record<string, Record<string, PartFor>> = {};
  for (const [file, words, to] of choices) {
    const note = readNote(fs.readFileSync(disk(file), "utf8"), file);
    const part = hiddenParts(note).find((p) => p.text.includes(words))!;
    hidden[note.id] = { ...hidden[note.id], [part.print]: to };
  }
  fs.writeFileSync(
    disk("quessaly/_atlas/world.yaml"),
    yaml.dump({ ...world(), hiddenParts: hidden }),
  );
}

async function build(campaign: string) {
  const quiet = (["log", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const built = await runBuild({ player: true, strict: true, campaign }, root);
  quiet.forEach((s) => s.mockRestore());
  return built;
}
/** Every file a campaign's players get, in one text. */
async function shipped(campaign = "main") {
  const built = await build(campaign);
  expect(built, built.error).toMatchObject({ ok: true });
  return (fs.readdirSync(store(campaign), { recursive: true }) as string[])
    .filter((f) => /\.(json|txt|html)$/.test(f))
    .map((f) => fs.readFileSync(path.join(store(campaign), f), "utf8"))
    .join("\n");
}
const entity = (id: string, campaign = "main") =>
  (
    JSON.parse(fs.readFileSync(path.join(store(campaign), "atlas.json"), "utf8"))
      .entities as Entity[]
  ).find((e) => e.id === id)!;
async function said(run: () => number | Promise<number>) {
  const lines: string[] = [];
  const spies = (["log", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation((l: string) => void lines.push(...l.split("\n"))),
  );
  const code = await run();
  spies.forEach((s) => s.mockRestore());
  return { code, lines };
}
const config = () => path.join(root, "atlas.config.json");
const scan = (campaign = "main") =>
  said(() => checkPlayerSecrets({ dir: store(campaign), config: config(), campaign }));

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hidden-parts-"));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  fs.rmSync(path.join(root, "content-next"), { recursive: true, force: true });
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  hosting("private");
});

describe("hidden parts in a player build", () => {
  it("one ticked for everyone is there, the one beside it is in no file", async () => {
    fs.writeFileSync(
      disk(HASKEL),
      text("%%He once put out every lamp at once.%%", "%%His brother keeps the drowned bell.%%"),
    );
    tick([HASKEL, "put out", "everyone"]);
    const all = await shipped();
    expect(entity("haskel-thimbleby").bodyHtml).toContain("<p>He once put out every lamp at once.");
    expect(all).not.toMatch(/drowned bell|%%|hiddenParts/);
    // Nor what is kept of the tick.
    const { hiddenParts: kept } = world() as { hiddenParts: Record<string, object> };
    expect(all).not.toContain(Object.keys(kept["haskel-thimbleby"])[0]);
    expect(await scan()).toEqual({ code: 0, lines: [] });
  }, 60_000);

  it("what goes through every other rule: a link to a hidden note, and its name", async () => {
    // The ninth lantern is DM only.
    fs.writeFileSync(disk(HASKEL), text("%%He found [[The Ninth Lantern|the old light]].%%"));
    tick([HASKEL, "He found", "everyone"]);
    expect(await shipped()).not.toMatch(/ninth|the old light/i);
    expect(entity("haskel-thimbleby").body).toContain("He found ….");
    // Its name in plain words stops the build, as anywhere in a note.
    fs.writeFileSync(disk(HASKEL), text("%%He found The Ninth Lantern.%%"));
    tick([HASKEL, "He found", "everyone"]);
    expect(await build("main")).toMatchObject({ ok: false });
  }, 60_000);

  it("a tick is of no use in a note the players don't get, or for a text that changed", async () => {
    fs.writeFileSync(disk(HASKEL), text("%%His brother keeps the drowned bell.%%"));
    const secret = fs.readFileSync(disk(NINTH), "utf8");
    fs.writeFileSync(disk(NINTH), `${secret}\n%%It burns under the harbour wall.%%\n`);
    tick([HASKEL, "drowned bell", "everyone"], [NINTH, "burns under", "everyone"]);
    fs.writeFileSync(disk(HASKEL), text("%%His sister keeps the drowned bell.%%"));
    expect(await shipped()).not.toMatch(/drowned bell|harbour wall/);
    const found = publishWarnings(readContent(root)).filter((f) => /hidden part/.test(f.message));
    expect(found).toMatchObject([
      { message: expect.stringMatching(/^A hidden part of Haskel Thimbleby changed after/) },
    ]);
  }, 60_000);

  it("a name only the vault's DM notes have is taken out of a part of a vault note", async () => {
    const synced = text("%%He sold [[Eel Bargain|the eels]] to [[Oskmark]].%%").replace(
      "  type: npc\n",
      "  type: npc\n  source: vault\n",
    );
    fs.writeFileSync(disk(HASKEL), synced);
    tick([HASKEL, "He sold", "everyone"]);
    expect(await shipped()).not.toMatch(/eel bargain|the eels/i);
    expect(entity("haskel-thimbleby").body).toContain("He sold … to [[Oskmark]].");
  }, 60_000);

  it("one for a character ships locked, opens with that key alone, and with no key not at all", async () => {
    const keys = characterKeysPath(path.join(root, "content-next"), "quessaly");
    fs.mkdirSync(path.dirname(keys), { recursive: true });
    fs.writeFileSync(keys, `Ada Quill: ${KEY}\n`);
    fs.writeFileSync(
      disk(HASKEL),
      text(
        "%%Your uncle paid him, by [[The Ninth Lantern]].%%",
        "%%Tam Rusk owes him nine lamps of oil.%%",
      ),
    );
    tick([HASKEL, "Your uncle", { for: "Ada Quill" }], [HASKEL, "nine lamps", { for: "Tam Rusk" }]);
    const all = await shipped();
    expect(all).not.toMatch(/your uncle|ninth|nine lamps|Ada Quill|Tam Rusk|invented-key/i);
    const { secrets, bodyHtml } = entity("haskel-thimbleby");
    expect(secrets).toMatchObject([{ id: "hidden-part-1", lockType: "character" }]);
    expect(bodyHtml!.match(/data-secret-id="[^"]+"/g)).toEqual(['data-secret-id="hidden-part-1"']);
    expect(await decryptSecret(secrets![0], KEY)).toBe("Your uncle paid him, by ….");
    expect(await decryptSecret(secrets![0], "another-key")).toBeNull();
    expect((await scan()).code).toBe(0);
    const about = publishWarnings(readContent(root)).map((f) => f.message);
    expect(about).toContain("A hidden part of Haskel Thimbleby for Tam Rusk is left out of the player site."); // prettier-ignore

    // The same content in a public repository: nobody gets it.
    hosting("public");
    await shipped();
    expect(entity("haskel-thimbleby").secrets ?? []).toEqual([]);
  }, 60_000);

  it("damaged choices show nothing and stop nothing", async () => {
    fs.writeFileSync(disk(HASKEL), text("%%His brother keeps the drowned bell.%%"));
    for (const damaged of ["everyone", ["everyone"], { "haskel-thimbleby": "everyone" }]) {
      fs.writeFileSync(
        disk("quessaly/_atlas/world.yaml"),
        yaml.dump({ ...world(), hiddenParts: damaged }),
      );
      expect(await shipped()).not.toContain("drowned bell");
    }
  }, 60_000);
});

describe("the scan for hidden text", () => {
  const plant = (change: (e: Entity) => void) => {
    const file = path.join(store("main"), "atlas.json");
    const atlas = JSON.parse(fs.readFileSync(file, "utf8"));
    change(atlas.entities.find((e: Entity) => e.id === "haskel-thimbleby"));
    fs.writeFileSync(file, JSON.stringify(atlas));
  };

  it("finds every part that wasn't shown, without its marks, and says only where it is written", async () => {
    fs.writeFileSync(
      disk(HASKEL),
      text(
        "%%He once put out every lamp at once.%%",
        "%%His **brother** keeps the [[Oskmark|drowned]] bell.%%",
        "%%Hates eels.%%",
      ),
    );
    tick([HASKEL, "put out", "everyone"]);
    await shipped();
    expect((await scan()).code).toBe(0);
    const clean = fs.readFileSync(path.join(store("main"), "atlas.json"), "utf8");
    for (const [where, leak] of [
      ["summary", "So: his brother keeps the drowned bell!"],
      ["bodyHtml", "<p>His <strong>brother</strong> keeps the <a>drowned</a> bell.</p>"],
      ["body", "He walks. Hates eels."],
    ] as const) {
      plant((e) => (e[where] = leak));
      const { code, lines } = await scan();
      expect(code, leak).toBe(13);
      expect(lines.join("\n")).toContain("haskel-thimbleby.md");
      expect(lines.join("\n")).not.toMatch(/drowned|eels/);
      fs.writeFileSync(path.join(store("main"), "atlas.json"), clean);
    }
    // For a campaign it can't know, and for a tick that is gone, the shown part is a leak too.
    const strict = await said(() =>
      checkPlayerSecrets({ dir: store("main"), config: config(), campaign: "nobody" }),
    );
    expect(strict.code).toBe(13);
    tick([HASKEL, "Hates", "everyone"]);
    expect((await scan()).code).toBe(13);
  }, 60_000);

  it("a line that players may read in another note is no leak", async () => {
    fs.writeFileSync(disk(HASKEL), text("%%The lamps are lit from the east.%%"));
    fs.appendFileSync(disk(GILDA), "\nThe lamps are lit from the east.\n");
    const { ok } = await build("main");
    expect(ok).toBe(true);
    expect(await scan()).toEqual({ code: 0, lines: [] });
  }, 60_000);

  const CATHEDRAL = "The Cathedral of the Silver Heron";
  const cathedral = (visibility: string) =>
    fs.writeFileSync(
      disk("quessaly/places/silver-heron.md"),
      `---\ntitle: ${CATHEDRAL}\natlas:\n  type: temple\n  visibility: ${visibility}\n---\n\nWhite stone.\n`,
    );
  const related = `%%\nRelated:\n- [[${CATHEDRAL}]]\n%%`;

  it("nor one that is a title, a property or a name on a map that players get", async () => {
    cathedral("player");
    const names = [
      "He keeps the harbour lamps burning all winter.",
      "Always counts the lamps twice over",
      "The long causeway of the drowned bells",
      "The landing where the eel boats tie up",
      "The marsh where the herons gather",
    ];
    fs.writeFileSync(
      disk(HASKEL),
      text(related, ...names.map((n) => `%%${n}%%`)).replace(
        "  type: npc\n",
        `  type: npc\n  summary: ${names[0]}\n  profile:\n    player:\n      visible_traits:\n        - ${names[1]}\n`,
      ),
    );
    type Named = { name?: string; label?: string; visibility?: string };
    type MapFile = { id: string } & Record<"routes" | "pins" | "regions", Named[]>;
    const w = world() as { maps: MapFile[] };
    const map = w.maps.find((m) => m.id === "quessaly-world")!;
    const open = (list: Named[]) => list.find((x) => x.visibility === "player")!;
    open(map.routes).name = names[2];
    open(map.pins).label = names[3];
    open(map.regions).name = names[4];
    fs.writeFileSync(disk("quessaly/_atlas/world.yaml"), yaml.dump(w));
    const all = await shipped();
    for (const n of [CATHEDRAL, ...names]) expect(all).toContain(n);
    expect(await scan()).toEqual({ code: 0, lines: [] });
  }, 60_000);

  it("but one that is the title of a hidden note is, also where a summary links to it", async () => {
    cathedral("dm");
    fs.writeFileSync(
      disk(HASKEL),
      text(related, `Seen at [[${CATHEDRAL}]].`).replace(
        "  type: npc\n",
        `  type: npc\n  summary: "[[${CATHEDRAL}]]"\n  profile:\n    dm:\n      truth: ${CATHEDRAL}\n`,
      ),
    );
    expect(await shipped()).not.toMatch(/silver.heron/i);
    expect(await scan()).toEqual({ code: 0, lines: [] });
    plant((e) => (e.summary = CATHEDRAL));
    expect((await scan()).code).toBe(13);
  }, 60_000);
});

describe("what is kept of a tick, in a public repository", () => {
  const check = () => said(() => checkVaultContent({ root, config: config() }));

  it("stops the publish as soon as its text isn't in the note beside it", async () => {
    hosting("public");
    fs.writeFileSync(disk(HASKEL), text("%%Bob did it%%"));
    tick([HASKEL, "Bob", "everyone"]);
    expect((await check()).code).toBe(0);
    fs.writeFileSync(disk(HASKEL), text("%%Eve did it%%"));
    const { code, lines } = await check();
    expect(code).toBe(19);
    expect(lines.join("\n")).not.toMatch(/Bob|Eve/);
    const report = { scan: "check-vault-content", label: "check-vault-content", code, lines };
    const found = explainScan(readContent(root), report as never);
    expect(found).toMatchObject([{ message: expect.stringMatching(/press Forget/) }]);
    hosting("private");
    expect((await check()).code).toBe(0);
  });

  it("and for one character always", async () => {
    hosting("public");
    fs.writeFileSync(disk(HASKEL), text("%%Bob did it%%"));
    tick([HASKEL, "Bob", { for: "Ada Quill" }]);
    const { code, lines } = await check();
    expect(code).toBe(19);
    expect(lines.join("\n")).not.toMatch(/Bob|Ada/);
  });
});
