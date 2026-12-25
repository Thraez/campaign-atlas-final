/**
 * R-63, R-79: a note deleted in the editor sits in `archive/`. Writing a new
 * one with the same name must not stop publishing or cut the links to it. The
 * registry's own scans run here on the stores the build wrote.
 *
 * Saltmeadow ships to both test campaigns. Gullwatch Stair, written here, ships
 * to `main` only: `sandbox` gives players only the notes it names.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import { deriveSecretsFromVault } from "../../../scripts/check-derived-secrets";
import { runPublishScans } from "../../../scripts/atlas/publishScan";
import { campaignArtifacts, scanTasks } from "../../../scripts/atlas/scanRegistry";

let root = "";
let configPath = "";
const at = (rel: string) => path.join(root, "content", rel);
const storeFile = (campaign: string) =>
  path.join(root, ".atlas-campaigns", campaign, "atlas/atlas.json");

function write(rel: string, text: string) {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), text);
}

const silence = () => {
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
};

/** The scans of the campaign's store that fail, by name. */
async function failing(campaign: string): Promise<string[]> {
  const ctx = { root, configPath, contentDir: at("") };
  const stores = campaignArtifacts(ctx).filter(
    (a) => a.campaign === campaign && a.layout === "store",
  );
  expect(stores).toHaveLength(1);
  const out: string[] = [];
  for (const t of scanTasks(ctx, stores)) if ((await t.run()) !== 0) out.push(t.scan);
  return out;
}

const namesFor = (campaign?: string) =>
  deriveSecretsFromVault(configPath, campaign).map((s) => s.name);

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-twin-")));
  fs.cpSync("content-next", at(""), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));
  configPath = path.join(root, "atlas.config.json");
  fs.writeFileSync(configPath, JSON.stringify({ ...cfg, contentRoot: "content" }));
  const old = fs
    .readFileSync(at("quessaly/places/saltmeadow.md"), "utf8")
    .replace("atlas:", "atlas:\n  aliases: [The Drowned Pasture]")
    .replace(/Sheep[^]*/, "An older text, only for the DM.\n");
  write("quessaly/archive/places/saltmeadow.md", old);
  const stair = "---\ntitle: Gullwatch Stair\natlas:\n  visibility: player\n---\nWorn steps.\n";
  write("quessaly/places/gullwatch-stair.md", stair);
  write("quessaly/archive/gullwatch-stair.md", stair);
  silence();
  const r = await runBuild({ player: true, strict: true }, root);
  vi.restoreAllMocks();
  expect(r, r.error).toMatchObject({ ok: true });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("a new note with the name of an archived one", () => {
  it("ships, with the links to it, and nothing of the archived text", () => {
    const atlas = JSON.parse(fs.readFileSync(storeFile("main"), "utf8"));
    const arch = atlas.entities.find((e: { id: string }) => e.id === "the-lantern-arch");
    expect(arch.bodyHtml).toContain("Saltmeadow");
    expect(JSON.stringify(atlas)).not.toContain("only for the DM");
  });

  it.each(["main", "sandbox"])("passes every scan of %s", async (campaign) => {
    expect(fs.readFileSync(storeFile(campaign), "utf8")).toContain("Saltmeadow");
    silence();
    expect(await failing(campaign)).toEqual([]);
  });

  it("lets through only the names the new note has, and only for that campaign", () => {
    const main = namesFor("main");
    expect(main).not.toContain("Saltmeadow");
    expect(main).not.toContain("saltmeadow");
    expect(main).not.toContain("Gullwatch Stair");
    expect(main).toContain("The Drowned Pasture");
    expect(namesFor("sandbox")).not.toContain("Saltmeadow");
    for (const other of ["sandbox", "(legacy)", undefined]) {
      expect(namesFor(other), String(other)).toContain("Gullwatch Stair");
    }
  });
});

it("a picture may have the new note's name only where that note ships", async () => {
  // Outside assets/, where the scan checks every picture's file name.
  const failsWithPicture = async (campaign: string) => {
    const picture = path.join(path.dirname(storeFile(campaign)), "gullwatch-stair.png");
    fs.copyFileSync("content-next/quessaly/_atlas/images/oskmark.png", picture);
    try {
      return (await failing(campaign)).includes("check-image-privacy");
    } finally {
      fs.rmSync(picture);
    }
  };
  silence();
  expect(await failsWithPicture("main")).toBe(false);
  expect(await failsWithPicture("sandbox")).toBe(true);
});

describe("a truly hidden name is still caught", () => {
  /** Run `check` with `text` planted in a shipped note of the built store. */
  async function planted<T>(campaign: string, text: string, check: () => Promise<T>): Promise<T> {
    const file = storeFile(campaign);
    const was = fs.readFileSync(file, "utf8");
    const atlas = JSON.parse(was);
    atlas.entities[0].bodyHtml += `<p>${text}</p>`;
    fs.writeFileSync(file, JSON.stringify(atlas));
    silence();
    try {
      return await check();
    } finally {
      fs.writeFileSync(file, was);
    }
  }
  const failingWith = (campaign: string, text: string) =>
    planted(campaign, text, () => failing(campaign));

  it("an archived note's other name", async () => {
    expect(await failingWith("main", "Once The Drowned Pasture.")).toContain(
      "check-derived-secrets",
    );
  });

  it("and the Publish check names the note it is from, not every archived one", async () => {
    write("quessaly/_drafts/lost-abbey.md", "---\ntitle: Lost Abbey\n---\nHidden.\n");
    try {
      const reasons = await planted("main", "They passed Lost Abbey.", () => runPublishScans(root));
      const inStore = reasons.filter(
        (r) => r.scan === "check-derived-secrets" && r.target === ".atlas-campaigns/main/atlas",
      );
      expect(inStore.map((r) => r.locator)).toEqual([
        { file: "content/quessaly/_drafts/lost-abbey.md" },
      ]);
    } finally {
      fs.rmSync(at("quessaly/_drafts/lost-abbey.md"));
    }
  });

  it("the archived name, in a campaign that doesn't get the new note", async () => {
    expect(await failingWith("sandbox", "Up the Gullwatch Stair.")).toContain(
      "check-derived-secrets",
    );
  });

  it.each([
    "quessaly/archive/lost-abbey.md",
    "quessaly/_dm/saltmeadow.md",
    "quessaly/_drafts/saltmeadow.md",
    "quessaly/archive/_dm/saltmeadow.md",
    "quessaly/_dm/archive/saltmeadow.md",
    "_dm/archive/saltmeadow.md",
  ])("the name of %s", async (rel) => {
    const title = rel.includes("lost") ? "Lost Abbey" : "Saltmeadow";
    write(rel, `---\ntitle: ${title}\n---\nHidden.\n`);
    try {
      expect(namesFor("main")).toContain(title);
      expect(await failingWith("main", `They passed ${title}.`)).toContain("check-derived-secrets");
    } finally {
      fs.rmSync(at(rel));
    }
  });
});
