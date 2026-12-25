// @vitest-environment node
/**
 * R-107: the promise in docs/LINKS.md. The address of a map and of a note, and that a link from
 * before a rename still opens what it named, without the site saying the old name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuild } from "../../scripts/build-atlas";
import { scanArtifactShape } from "../../scripts/check-artifact-shape";
import { planImport, planWrites } from "../../scripts/atlas/editor-routes/importPlan";
import { applyImport } from "../../scripts/atlas/editor-routes/importRuns";
import { entityHref, parseDeepLink, serializeDeepLink } from "@/atlas/deepLink";
import { currentAddress, FORMER_MARK, formerIdsOf } from "@/atlas/formerAddress";
import { readNote } from "@/atlas/content/readNote";
import type { AtlasProject } from "@/atlas/content/schema";
import { chooseFolders } from "./helpers/vaultFolders";

const REPO = path.resolve(__dirname, "../..");
const FENNICK = "npcs/odd-fennick.md";
let tmp: string;
let root: string;
const at = (rel: string) => path.join(root, "content-next/quessaly", rel);
const read = (rel: string) => fs.readFileSync(at(rel), "utf8");
const edit = (rel: string, was: string, now: string) => {
  const text = read(rel);
  expect(text).toContain(was);
  fs.writeFileSync(at(rel), text.replace(was, now));
};
/** A note's former ids, and its id when it gets another one. */
const former = (rel: string, ids: string, id = "") =>
  edit(rel, "atlas:\n", `atlas:\n${id && `  id: ${id}\n`}  formerIds: [${ids}]\n`);
const formerMap = (id: string, ids: string) =>
  edit(
    "_atlas/world.yaml",
    `  - id: ${id}\n    name`,
    `  - id: ${id}\n    formerIds: [${ids}]\n    name`,
  );

async function build() {
  const r = await runBuild({ player: true, strict: true }, root);
  expect(r, r.error).toMatchObject({ ok: true });
  const said = [console.log, console.warn, console.error].flatMap((f) => vi.mocked(f).mock.calls);
  const warnings = said.flat().join("\n");
  const store = (c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
  const text = (c: string) =>
    ["atlas.json", "search-index.json"]
      .map((f) => fs.readFileSync(path.join(store(c), f), "utf8"))
      .join("\n");
  const atlas = (c: string): AtlasProject =>
    JSON.parse(fs.readFileSync(path.join(store(c), "atlas.json"), "utf8"));
  return { warnings, text, atlas };
}
const opens = async (project: AtlasProject, search: string) =>
  parseDeepLink((await currentAddress(project, search)) ?? search);

beforeEach(() => {
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockReturnValue();
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "links-that-last-")));
  root = path.join(tmp, "repo");
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  chooseFolders(path.join(root, "content-next"));
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  for (const f of ["atlas.config.json", "atlas.next.config.json"]) {
    fs.writeFileSync(path.join(root, f), JSON.stringify({ ...cfg, hosting: "private" }));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("the address", () => {
  it("of a note and of a map is the one in docs/LINKS.md", () => {
    const note = {
      campaign: "main",
      mapId: null,
      entityId: "odd-fennick",
      center: null,
      zoom: null,
    };
    const map = { ...note, mapId: "oskmark", entityId: null };
    expect(entityHref("odd-fennick", "main")).toBe("/atlas?c=main&entity=odd-fennick");
    expect(`/atlas?${serializeDeepLink(note)}`).toBe("/atlas?c=main&entity=odd-fennick");
    expect(`/atlas?${serializeDeepLink(map)}`).toBe("/atlas?c=main&map=oskmark");
    const doc = fs.readFileSync(path.join(REPO, "docs/LINKS.md"), "utf8");
    expect(doc).toContain("/atlas?c=<campaign id>&entity=<note id>");
    expect(doc).toContain("/atlas?c=<campaign id>&map=<map id>");
  });
});

describe("a link from before a rename", () => {
  it("opens the note and the map, and the site doesn't say the old id", async () => {
    former(FENNICK, "the-false-heir, lamp-boy", "odd-fennick-2");
    formerMap("oskmark", "drowned-kingdom");
    const { text, atlas } = await build();
    for (const c of ["main", "sandbox"]) {
      expect(text(c)).not.toMatch(/false.heir|lamp.boy|drowned.kingdom|formerIds/i);
      expect(scanArtifactShape(atlas(c)).violations).toEqual([]);
    }
    const main = atlas("main");
    for (const old of ["the-false-heir", "lamp-boy"]) {
      expect((await opens(main, `?c=main&entity=${old}`)).entityId).toBe("odd-fennick-2");
    }
    const link = await opens(main, "?map=drowned-kingdom&entity=lamp-boy&cx=10&cy=20&cz=1.0");
    expect(link).toMatchObject({
      mapId: "oskmark",
      entityId: "odd-fennick-2",
      center: { x: 10, y: 20 },
    });
    expect(await currentAddress(main, "?entity=nobody")).toBeNull();
    expect(await currentAddress(main, "?entity=marra-quillon")).toBeNull();
    // Another campaign's marks are other ones, so two sites can't be laid side by side.
    const marks = (c: string) => atlas(c).maps.find((m) => m.id === "oskmark")!.former!;
    expect(marks("main")[0]).toMatch(FORMER_MARK);
    expect(marks("main")).not.toEqual(marks("sandbox"));
  }, 60_000);

  it("stays not found for what this campaign may not see", async () => {
    former("lore/the-ninth-lantern.md", "old-lantern");
    formerMap("brindlecross", "old-cross");
    const { atlas } = await build();
    expect(await currentAddress(atlas("main"), "?entity=old-lantern")).toBeNull();
    expect((await opens(atlas("main"), "?map=old-cross")).mapId).toBe("brindlecross");
    expect(await currentAddress(atlas("sandbox"), "?map=old-cross")).toBeNull();
    expect(JSON.stringify(atlas("sandbox"))).not.toContain('"former"');
  }, 60_000);

  it("never takes the address of a living note, a hidden name, or one that two notes claim", async () => {
    former(FENNICK, "marra-quillon, The-Ninth-Lantern, the-murkwater, reed-man");
    former("npcs/wexley-tarn.md", "reed-man");
    formerMap("oskmark", "tallowford");
    const { atlas, warnings } = await build();
    expect(JSON.stringify(atlas("main"))).not.toContain('"former"');
    expect(await currentAddress(atlas("main"), "?entity=marra-quillon")).toBeNull();
    for (const id of ["marra-quillon", "The-Ninth-Lantern", "the-murkwater", "reed-man"]) {
      expect(warnings).toContain(`its former id "${id}"`);
    }
  }, 60_000);
});

describe("the shape scan", () => {
  it("stops a former id that ships as it is", () => {
    const visible = { id: "a", visibility: "player" };
    const fields = (atlas: object) => scanArtifactShape(atlas).violations.map((v) => v.field);
    expect(fields({ entities: [{ ...visible, former: ["the-false-heir"] }] })).toContain("former");
    expect(fields({ maps: [{ id: "m", former: "x" }] })).toContain("former");
    expect(fields({ maps: [{ id: "m", formerIds: [] }] })).toContain("formerIds");
    expect(fields({ entities: [{ ...visible, former: ["0".repeat(32)] }] })).toEqual([]);
  });
});

describe("Sync", () => {
  const PIP = "03_Entities/NPCs/Pip Sorrel.md";
  const inVault = (text: string, name = "Pip Sorrel") => {
    const file = path.join(tmp, "vault", path.dirname(PIP), `${name}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const sync = async () => {
    const vault = { root: path.join(tmp, "vault"), folders: [], ignore: [] };
    const req = { world: "quessaly", vault };
    const { check } = await planImport(root, req);
    const writes = await planWrites(root, req, check.lines);
    return applyImport(root, writes, { world: "quessaly", kind: "sync" });
  };
  const note = (id: string) => readNote(read(`npcs/${id}.md`), `${id}.md`);

  it("writes the id a note had when the vault gives it another, and keeps the list", async () => {
    inVault("---\natlas:\n  visibility: player\n---\nSells rope.\n");
    await sync();
    expect(formerIdsOf(note("pip-sorrel").atlas)).toEqual([]);
    inVault("---\natlas:\n  id: pip\n  visibility: player\n---\nSells rope.\n");
    await sync();
    expect(formerIdsOf(note("pip").atlas)).toEqual(["pip-sorrel"]);
    // The old note is the DM's to delete. While it is there, its address is its own.
    fs.rmSync(at("npcs/pip-sorrel.md"));
    inVault("---\natlas:\n  id: pip-of-low-quay\n  visibility: player\n---\nSells twine.\n");
    await sync();
    expect(formerIdsOf(note("pip-of-low-quay").atlas)).toEqual(["pip-sorrel", "pip"]);
    inVault("---\natlas:\n  id: pip-of-low-quay\n  visibility: player\n---\nSells tar.\n");
    await sync();
    expect(note("pip-of-low-quay").body).toContain("tar");
    expect(formerIdsOf(note("pip-of-low-quay").atlas)).toEqual(["pip-sorrel", "pip"]);
  });

  const as = (id: string, body: string, visibility = "player") =>
    `---\natlas:\n  id: ${id}\n  visibility: ${visibility}\n---\n${body}\n`;

  it("doesn't take a new note for the old one because it has its file name", async () => {
    inVault(as("pip-one", "Sells rope."));
    await sync();
    // The first note goes to another file, and another note gets the name it had.
    inVault(as("pip-one", "Sells rope and tar."), "Pip Senior");
    inVault(as("pip-two", "A cat."));
    await sync();
    expect(note("pip-one").body).toContain("tar");
    expect(formerIdsOf(note("pip-two").atlas)).toEqual([]);
  });

  it("doesn't when the vault's file becomes a note the atlas has already", async () => {
    inVault(as("pip-one", "Sells rope."));
    inVault(as("pip-two", "A cat."), "Cat");
    await sync();
    fs.rmSync(path.join(tmp, "vault", path.dirname(PIP), "Cat.md"));
    inVault(as("pip-two", "A cat with a bell."));
    await sync();
    expect(note("pip-two").body).toContain("bell");
    expect(formerIdsOf(note("pip-two").atlas)).toEqual([]);
  });

  it("never writes the id of a note players couldn't see: they had no link to it", async () => {
    inVault(as("the-betrayer", "Sold the town.", "dm"));
    await sync();
    inVault(as("inn-keeper", "Pours ale."));
    await sync();
    expect(note("inn-keeper").body).toContain("ale");
    expect(formerIdsOf(note("inn-keeper").atlas)).toEqual([]);
  });

  it("keeps an embed of a note named like a file, also when only the note around it changes", async () => {
    inVault(as("mister", "Buys rope."), "Mr.Van\u00e9");
    const text = (n: string) =>
      `${n}. ![[Mr.Vane\u0301|him]] ![[Mr.Van\u00e9.md#Past]] ![[plan.draw-io]]${n === "One" ? "" : " ![[Nobody.md]]"}`;
    for (const n of ["One", "Two"]) {
      inVault(as("pip-one", text(n)));
      await sync();
      expect(note("pip-one").body.trim()).toBe(
        `${n}. [[Mr.Vane\u0301|him]] [[Mr.Van\u00e9.md#Past]]${n === "One" ? "" : "  [[Nobody.md]]"}`,
      );
    }
  });

  it("takes no file for a note because a title holds its name", async () => {
    inVault("---\ntitle: Plans/Veil.heic\natlas:\n  visibility: dm\n---\nMine.\n", "Plans");
    inVault(as("pip-one", "One. ![[Veil.heic]]"));
    await sync();
    expect(note("pip-one").body.trim()).toBe("One.");
  });

  it("keeps the id when only the file has another name", async () => {
    inVault("---\natlas:\n  visibility: player\n---\nSells rope.\n");
    await sync();
    const dir = path.join(tmp, "vault", path.dirname(PIP));
    fs.renameSync(path.join(dir, "Pip Sorrel.md"), path.join(dir, "Old Pip.md"));
    await sync();
    expect(note("pip-sorrel")).toMatchObject({ id: "pip-sorrel", title: "Old Pip" });
  });
});
