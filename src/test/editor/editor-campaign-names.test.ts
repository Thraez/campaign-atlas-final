// @vitest-environment node
/**
 * Names of campaigns that stop a publish: the editor says so before, and the
 * publish check names the campaign, not the thing that has the same name.
 * Against the build itself.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkSourceTexts, type SourceSet } from "@/atlas/content/v2SourceSet";
import { nameWarning } from "@/editor/model/campaignNames";
import * as c from "@/editor/model/commands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { runBuild } from "../../../scripts/build-atlas";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { explainBuild } from "../../../scripts/atlas/editor-publish/explain";
import { readSourceFiles } from "../../../scripts/atlas/editor-routes/contentRoot";
import { editorNote } from "@/test/helpers/editorNote";

const read = (dir: string): SourceSet => {
  const r = checkSourceTexts(readSourceFiles(dir));
  if (r.ok === false) throw new Error(r.issues[0].message);
  return r.set;
};
const set = read(path.resolve("content-next"));
const NOTES = [editorNote({ id: "gilda-moth", title: "Gilda Moth", aliases: ["The Ferrywoman"] })];

describe("a campaign's name", () => {
  it.each(["Lantern Road", " lantern  road", "Lantern", "The Lantern Road Players"])(
    'can\'t be "%s" beside "Lantern Road"',
    (name) => {
      expect(() => c.addCampaign("new", name, null)(set)).toThrow(c.CommandError);
      expect(() => c.updateCampaign("sandbox", { name })(set)).toThrow(c.CommandError);
    },
  );

  it("may be its own, written another way, or share a word with another", () => {
    const next = c.updateCampaign("main", { name: "LANTERN ROAD" })(set);
    expect(next.campaigns.get("main")!.name).toBe("LANTERN ROAD");
    expect(() => c.addCampaign("new", "Lanternlight", null)(set)).not.toThrow();
    expect(() => c.addCampaign("new", "Old Road", null)(set)).not.toThrow();
  });

  const warning = (name: string, alone = false) =>
    nameWarning(set, NOTES, name, campaignVerdicts(set, NOTES, "sandbox"), alone);

  it("is warned about when something in the atlas has it", () => {
    const world = set.worlds.get("quessaly")!.world.name;
    expect(warning(world)).toMatch(new RegExp(`^The world ".*${world}.*" has this name too`));
    expect(warning("ferrywoman")).toMatch(/^The note "The Ferrywoman" has this name in it/);
    expect(warning("Friday Table")).toBeNull();
    expect(warning("")).toBeNull();
    // No other site could say it.
    expect(warning("Brindlecross", true)).toMatch(/don't know yet/);
    expect(warning("Oskmark", true)).toBeNull();
  });

  it("is warned about when it gives away what its players don't know yet", () => {
    expect(warning("Heroes of Brindlecross")).toMatch(/the map "Brindlecross".*don't know yet/);
    expect(warning("Heroes of Oskmark")).toBeNull();
  });
});

describe("the publish check", () => {
  let root: string;
  let lines: string[];
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "campaign-names-")));
    fs.cpSync("content-next", path.join(root, "content"), { recursive: true });
    const cfg = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));
    fs.writeFileSync(
      path.join(root, "atlas.config.json"),
      JSON.stringify({ ...cfg, contentRoot: "content" }),
    );
    lines = [];
    for (const m of ["log", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation(
        (...a) => void lines.push(...a.join(" ").split("\n")),
      );
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const rename = (id: string, name: string) => {
    const file = path.join(root, "content/_atlas/campaigns", `${id}.yaml`);
    const text = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, text.replace(/^name:.*$/m, `name: ${name}`));
  };
  const explained = async () => {
    const r = await runBuild({ player: true, strict: true }, root);
    expect(r.ok).toBe(false);
    if (r.error) lines.push(...r.error.split("\n"));
    return explainBuild(readContent(root), 12, lines);
  };

  it("names the campaign that has a world's name", async () => {
    rename("main", "Quessaly");
    const found = await explained();
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) {
      expect(f.message).toMatch(/^The campaign "Quessaly" has the name of something else/);
      expect(f.target).toBeUndefined();
    }
  });

  it("names the campaign whose own name gives something away", async () => {
    rename("sandbox", "Heroes of Brindlecross");
    const [f] = await explained();
    expect(f.message).toMatch(
      /^The name of the campaign "Heroes of Brindlecross" gives away "brind/i,
    );
    expect(f.target).toBeUndefined();
  });
});
