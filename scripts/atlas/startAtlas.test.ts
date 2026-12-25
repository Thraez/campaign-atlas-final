/** Starting an atlas from nothing: the files, the refusals, and that an empty one builds safely. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sourceText } from "../../src/atlas/content/v2SourceSet";
import { runBuild } from "../build-atlas";
import { editorConfigFile, newEditorOwnsLive, realEntries } from "./liveContent";
import { loadAtlasModel } from "./loadAtlasModel";
import { startAtlas } from "./startAtlas";

const REPO = path.resolve(__dirname, "../..");
let root: string;
let content: string;
const put = (rel: string, data: string | Buffer = "x") => {
  const abs = path.join(content, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
};
const CONFIG = {
  ...JSON.parse(fs.readFileSync(path.join(REPO, "atlas.config.json"), "utf8")),
  contentRoot: "content",
  outputDir: ".atlas-campaigns",
  pagesCampaign: "main",
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-atlas-")));
  content = path.join(root, "content");
  fs.writeFileSync(path.join(root, "atlas.config.json"), JSON.stringify(CONFIG));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("startAtlas", () => {
  it("writes an empty atlas with one campaign that sees nothing, and creates the folder", () => {
    startAtlas(content, "  Friday: the #1 Table ");
    const { model } = loadAtlasModel(content, CONFIG, { root });
    expect(model.worlds).toEqual([]);
    expect(model.campaigns).toHaveLength(1);
    expect(model.campaigns[0]).toMatchObject({
      id: "main",
      name: "Friday: the #1 Table",
      notes: "hidden",
    });
    expect(Object.keys(model.campaigns[0].maps)).toEqual([]);
  });

  it("starts beside a README, dotfiles and empty folders, and keeps them", () => {
    put("README.md", "mine");
    put("vale/.gitkeep", "");
    startAtlas(content, "Friday");
    expect(fs.readFileSync(path.join(content, "README.md"), "utf8")).toBe("mine");
    expect(fs.existsSync(path.join(content, "_atlas/campaigns/main.yaml"))).toBe(true);
  });

  it.each([
    "vale/_atlas/world.yaml",
    "_atlas/campaigns/main.yaml",
    "_atlas/atlas.yaml",
    "notes/README.md",
    "picture.png",
  ])("refuses a folder that holds %s and changes nothing", (rel) => {
    put(rel, "old");
    const before = fs.readdirSync(content, { recursive: true });
    expect(() => startAtlas(content, "Friday")).toThrow(/Reload the page/);
    expect(fs.readdirSync(content, { recursive: true })).toEqual(before);
    expect(fs.readFileSync(path.join(content, rel), "utf8")).toBe("old");
  });

  it("refuses names players can't get", () => {
    expect(() => startAtlas(content, "  ")).toThrow("Give your campaign a name.");
    expect(() => startAtlas(content, "Friday %%the secret%%")).toThrow("This name can't be used");
    expect(fs.existsSync(content)).toBe(false);
  });

  it("leaves nothing behind when a file can't be written", () => {
    const real = fs.writeFileSync;
    vi.spyOn(fs, "writeFileSync").mockImplementation((f, ...rest) => {
      if (String(f).endsWith("atlas.yaml")) throw new Error("disk full");
      real(f, ...rest);
    });
    expect(() => startAtlas(content, "Friday")).toThrow("disk full");
    expect(realEntries(content)).toEqual([]);
  });
});

describe("whose content it is", () => {
  it("content that is missing or empty belongs to the new editor", () => {
    expect(newEditorOwnsLive(root)).toBe(true);
    put(".gitkeep", "");
    put("README.md");
    expect(editorConfigFile(root)).toBe("atlas.config.json");
  });

  it("v1 content stays with the old one, and a config that names no folder is nobody's", () => {
    put("vale/_atlas/world.yaml");
    expect(newEditorOwnsLive(root)).toBe(false);
    fs.rmSync(content, { recursive: true });
    fs.writeFileSync(path.join(root, "atlas.config.json"), "{}");
    expect(newEditorOwnsLive(root)).toBe(false);
  });
});

describe("the builds of a new atlas", () => {
  beforeEach(() => {
    for (const m of ["log", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation(() => {});
    }
  });
  const store = (file: string) => path.join(root, ".atlas-campaigns", "main", "atlas", file);

  it("an empty one builds for players and for the DM", async () => {
    put("README.md", "# About this folder\n");
    startAtlas(content, "Friday Table");
    const player = await runBuild({ player: true, strict: true }, root);
    expect(player, player.error).toMatchObject({ ok: true });
    const atlas = JSON.parse(fs.readFileSync(store("atlas.json"), "utf8"));
    expect(atlas).toMatchObject({ campaign: { id: "main", name: "Friday Table" }, maps: [] });
    expect(JSON.stringify(atlas)).not.toContain("About this folder");
    const dm = await runBuild({ player: false, strict: false }, root);
    expect(dm, dm.error).toMatchObject({ ok: true });
  });

  it("a hidden first map: nothing of it ships", async () => {
    startAtlas(content, "Friday Table");
    const atlasFile = path.join(content, "_atlas/atlas.yaml");
    fs.writeFileSync(
      atlasFile,
      fs
        .readFileSync(atlasFile, "utf8")
        .replace("worlds: []", "worlds: [gloomfen]")
        .replace(
          "onOcean: []",
          "onOcean: [{ map: gloomfen-map, x: 10, y: 10, scale: 1, rotation: 0 }]",
        ),
    );
    put(
      "gloomfen/_atlas/images/marsh.png",
      await sharp({ create: { width: 40, height: 20, channels: 3, background: "#345" } })
        .png()
        .toBuffer(),
    );
    put(
      "gloomfen/_atlas/world.yaml",
      sourceText(
        "gloomfen/_atlas/world.yaml",
        {
          schemaVersion: 2,
          world: { id: "gloomfen", name: "Gloomfen" },
          maps: [
            {
              id: "gloomfen-map",
              name: "Gloomfen Marsh",
              width: 40,
              height: 20,
              scale: { unitsPerPixel: 1, unitLabel: "mi" },
              zoom: { min: -2, max: 3 },
              layers: [{ id: "base", src: "images/marsh.png", x: 0, y: 0, width: 40, height: 20 }],
            },
          ],
        } as never,
        null,
      ),
    );
    const r = await runBuild({ player: true, strict: true }, root);
    expect(r, r.error).toMatchObject({ ok: true });
    for (const f of fs.readdirSync(path.dirname(store("x")), {
      recursive: true,
      withFileTypes: true,
    })) {
      expect(f.name).not.toMatch(/\.(png|webp)$/);
      if (f.isFile()) {
        const text = fs.readFileSync(path.join(f.parentPath, f.name), "utf8");
        expect(text).not.toMatch(/gloomfen|marsh/i);
      }
    }
  });
});
