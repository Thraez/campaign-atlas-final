// @vitest-environment node
/**
 * Artifact shape assertions.
 *
 * Builds the sentinel-vault fixture under --player --strict and asserts the
 * shape gate finds zero violations. Also constructs a deliberately malformed
 * atlas.json in memory and asserts the CLI exits 11 with each violation listed.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runBuildCli } from "./helpers/buildInProcess";
import { scanArtifactShape, scanSearchIndex } from "../../scripts/check-artifact-shape";
import { DM_CONTENT_SENTINELS } from "../../scripts/check-no-secrets";
import { runScript } from "./helpers/runScript";

const ROOT = path.resolve(__dirname, "../..");
const SHAPE_SCRIPT = path.resolve(ROOT, "scripts/check-artifact-shape.ts");
// The build runs in-process; the check scripts still run as CLIs.
const buildCli = (args: string[]) => runBuildCli(args, ROOT);
const FIXTURE = path.resolve(__dirname, "fixtures/sentinel-vault");

let tmpRoot: string;
beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-shape-"));
});
afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe.sequential("artifact shape gate", () => {
  it("clean player build of sentinel-vault has zero shape violations", async () => {
    const out = path.join(tmpRoot, "build");
    const build = await buildCli([
      "--player",
      "--strict",
      "--config",
      path.join(FIXTURE, "atlas.config.json"),
      "--out",
      out,
    ]);
    expect(build.status, build.stderr + build.stdout).toBe(0);
    const atlas = JSON.parse(fs.readFileSync(path.join(out, "atlas.json"), "utf8"));
    const r = scanArtifactShape(atlas);
    expect(r.violations, JSON.stringify(r.violations, null, 2)).toHaveLength(0);

    const cli = runScript(SHAPE_SCRIPT, [path.join(out, "atlas.json")]);
    expect(cli.status, cli.stderr).toBe(0);
  });

  it("CLI exits 11 and lists each violation for a malformed atlas.json", async () => {
    const dir = path.join(tmpRoot, "bad");
    fs.mkdirSync(dir, { recursive: true });
    const bad = {
      version: "1",
      publishedAt: new Date().toISOString(),
      worlds: [],
      maps: [],
      placements: [],
      assets: [],
      entities: [
        {
          id: "leak-vis",
          title: "Leak Vis",
          type: "note",
          visibility: "dm",
          aliases: [],
          tags: [],
          images: [],
          body: "ok",
          bodyHtml: "ok",
          frontmatter: {},
          sourcePath: "",
          links: [],
          backlinks: [],
        },
        {
          id: "leak-source",
          title: "Leak Source",
          type: "note",
          visibility: "player",
          aliases: [],
          tags: [],
          images: [],
          body: "ok",
          bodyHtml: "ok",
          frontmatter: {},
          sourcePath: "content/secret.md",
          links: [],
          backlinks: [],
        },
        {
          id: "leak-block",
          title: "Leak Block",
          type: "note",
          visibility: "player",
          aliases: [],
          tags: [],
          images: [],
          body: "before %% leak %% after",
          bodyHtml: "ok",
          frontmatter: {},
          sourcePath: "",
          links: [],
          backlinks: [],
        },
      ],
    };
    const file = path.join(dir, "atlas.json");
    fs.writeFileSync(file, JSON.stringify(bad));
    const cli = runScript(SHAPE_SCRIPT, [file]);
    expect(cli.status).toBe(11);
    const out = cli.stdout + cli.stderr;
    expect(out).toMatch(/leak-vis/);
    expect(out).toMatch(/leak-source/);
    expect(out).toMatch(/leak-block/);
    expect(out).toMatch(/visibility/);
    expect(out).toMatch(/sourcePath/);
    expect(out).toMatch(/unstripped %% DM markup/);
  });
});

describe("scanArtifactShape — soundscape assertions", () => {
  function makeAtlas(soundscapeOverride?: unknown) {
    return {
      version: "1",
      publishedAt: "",
      worlds: [],
      maps: [
        {
          id: "test-map",
          name: "Test",
          soundscape: soundscapeOverride,
        },
      ],
      placements: [],
      assets: [],
      entities: [],
    };
  }

  it("clean soundscape with neutralised IDs and no names → zero violations", async () => {
    const atlas = makeAtlas({
      enabled: true,
      areas: [
        { id: "area-0", bed: { src: "atlas/assets/audio/abc12345.ogg" }, visibility: "player" },
        { id: "area-1", bed: { src: "atlas/assets/audio/def67890.ogg" }, regionId: "r1" },
      ],
    });
    const r = scanArtifactShape(atlas);
    expect(r.violations.filter((v) => v.field.includes("soundscape"))).toHaveLength(0);
  });

  it("flags a sound-only area with no visibility (missing is dm, ADR-0001 addendum)", async () => {
    const atlas = makeAtlas({
      areas: [{ id: "area-0", bed: { src: "audio/x.ogg" } }],
    });
    const r = scanArtifactShape(atlas);
    expect(
      r.violations.some((v) => v.field.includes("soundscape") && v.message.includes("visibility")),
    ).toBe(true);
  });

  it("flags a DM-visibility area", async () => {
    const atlas = makeAtlas({
      areas: [{ id: "area-0", bed: { src: "audio/x.ogg" }, visibility: "dm" }],
    });
    const r = scanArtifactShape(atlas);
    expect(
      r.violations.some((v) => v.field.includes("soundscape") && v.message.includes("visibility")),
    ).toBe(true);
  });

  it("flags an area with a non-neutralised id", async () => {
    const atlas = makeAtlas({
      areas: [{ id: "dungeon-lair", bed: { src: "audio/x.ogg" } }],
    });
    const r = scanArtifactShape(atlas);
    expect(
      r.violations.some((v) => v.field.includes("soundscape") && v.message.includes("id")),
    ).toBe(true);
  });

  it("flags an area that still has a name", async () => {
    const atlas = makeAtlas({
      areas: [{ id: "area-0", bed: { src: "audio/x.ogg" }, name: "Ye Olde Tavern" }],
    });
    const r = scanArtifactShape(atlas);
    expect(
      r.violations.some((v) => v.field.includes("soundscape") && v.message.includes("name")),
    ).toBe(true);
  });
});

describe("scanArtifactShape — the ocean's sound (R-123)", () => {
  const fields = (sound: unknown) =>
    scanArtifactShape({ maps: [], entities: [], ocean: { sound } }).violations.map((v) => v.field);
  const src = "atlas/assets/audio/0a1b2c3d.ogg";

  it("takes a bed with hashed files or a web address, and an ocean without one", () => {
    expect(fields({ bed: { src, srcFallback: src, gain: 0.5 } })).toEqual([]);
    expect(fields({ bed: { src: "https://example.test/sea.ogg" } })).toEqual([]);
    expect(fields(undefined)).toEqual([]);
  });

  it("names whatever else is in it", () => {
    expect(fields({ world: "vale", visibility: "player", bed: { src } })).toEqual([
      "ocean.sound.world",
      "ocean.sound.visibility",
    ]);
    expect(fields({ bed: { src: "audio/kraken-wakes.ogg", srcFallback: `../${src}`, title: "x" } })).toEqual(["ocean.sound.bed.title", "ocean.sound.bed.src", "ocean.sound.bed.srcFallback"]); // prettier-ignore
    for (const gain of ["loud", null]) {
      expect(fields({ bed: { src, gain } })).toEqual(["ocean.sound.bed.gain"]);
    }
    expect(fields({})).toEqual(["ocean.sound.bed"]);
    expect(fields(null)).toEqual(["ocean.sound.bed"]);
  });
});

describe("scanSearchIndex — leak coverage lives on bodyText, not the removed body field", () => {
  it("flags a DM sentinel leaked in bodyText (the shipped field)", async () => {
    const r = scanSearchIndex([
      {
        id: "leak",
        title: "Leak",
        type: "note",
        aliases: [],
        tags: [],
        bodyText: DM_CONTENT_SENTINELS[0],
      },
    ]);
    expect(r.violations.some((v) => v.field === "search.bodyText")).toBe(true);
  });

  it("does not scan a body field even if one is present (it is no longer shipped)", async () => {
    const r = scanSearchIndex([
      {
        id: "clean",
        title: "Clean",
        type: "note",
        aliases: [],
        tags: [],
        body: DM_CONTENT_SENTINELS[0],
      },
    ]);
    expect(r.violations).toHaveLength(0);
  });
});

describe("dateLabel (renamed from dateRaw) is still scanned", () => {
  it("scanArtifactShape flags DM markup in an entity's dateLabel", async () => {
    const r = scanArtifactShape({
      version: "1",
      publishedAt: "",
      worlds: [],
      maps: [],
      placements: [],
      assets: [],
      entities: [
        {
          id: "dated",
          title: "Dated",
          type: "event",
          visibility: "player",
          sourcePath: "",
          dateLabel: "612 %% leak %%",
        },
      ],
    });
    expect(r.violations.some((v) => v.entityId === "dated" && v.field === "dateLabel")).toBe(true);
  });

  it("scanSearchIndex flags a DM sentinel in a search entry's dateLabel", async () => {
    const r = scanSearchIndex([
      {
        id: "dated",
        title: "Dated",
        type: "event",
        aliases: [],
        tags: [],
        dateLabel: DM_CONTENT_SENTINELS[0],
      },
    ]);
    expect(r.violations.some((v) => v.field === "search.dateLabel")).toBe(true);
  });
});
