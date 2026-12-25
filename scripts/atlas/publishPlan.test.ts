/**
 * R-19: `atlas:publish` covers every campaign. v1 content keeps today's chain
 * (snapshot, player build, one site build into dist, the scans); v2 content
 * gets a player store and a site build per campaign, from a public dir that
 * holds the app's static files and that campaign's store only.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parsePublishArgs,
  publishPlan,
  runPlan,
  CAMPAIGN_SITE_STATIC_FILES,
  stageCampaignPublicDir,
  type PublishStep,
} from "./publishPlan";
import { CAMPAIGN_PUBLIC_DIR_ENV, sitePublicDir } from "./campaignSitePublicDir";
import { contentDigest, contentProblem, stampPathFor, stampProblem } from "./scansStamp";
import { CHARACTER_KEYS_VARIABLE } from "../../src/atlas/secrets/characterKeysFile";
import { linkDir } from "../../src/test/helpers/links";

const ROOT = path.resolve(__dirname, "../..");
const V1_SITE = path.join(ROOT, "src/test/fixtures/migrate-v2-site");
const V2_CONTENT = path.resolve(__dirname, "../../src/test/fixtures/scan-registry/v2/content");

const temps: string[] = [];
afterAll(() => {
  for (const t of temps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});
function tmp(label: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `publish-plan-${label}-`));
  temps.push(d);
  return d;
}
function write(file: string, text = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .sort();
}
const runs = (plan: PublishStep[]) => plan.filter((s) => s.run).map((s) => s.run!.join(" "));

/** A v2 root: the scan-registry fixture's content (campaigns `a` and `b`). */
function v2Root(extra: object = {}): { root: string; configPath: string } {
  const root = tmp("v2");
  fs.cpSync(V2_CONTENT, path.join(root, "content"), { recursive: true });
  const configPath = path.join(root, "atlas.next.config.json");
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      contentRoot: "content",
      outputDir: ".atlas-campaigns",
      include: ["**/*.md"],
      exclude: [],
      ...extra,
    }),
  );
  return { root, configPath };
}

describe("parsePublishArgs", () => {
  it("defaults to atlas.config.json", () => {
    expect(parsePublishArgs([])).toEqual({ configPath: "atlas.config.json" });
  });
  it("takes --config <file> and --config=<file>", () => {
    expect(parsePublishArgs(["--config", "atlas.next.config.json"]).configPath).toBe(
      "atlas.next.config.json",
    );
    expect(parsePublishArgs(["--config=x.json"]).configPath).toBe("x.json");
  });
  it("refuses an unknown argument or a missing value", () => {
    expect(() => parsePublishArgs(["--confg", "x"])).toThrow(/--confg/);
    expect(() => parsePublishArgs(["--config"])).toThrow(/--config/);
  });
});

describe("publishPlan: v1 content", () => {
  it("is today's chain: snapshot, player build, one site build into dist, the scans", () => {
    const plan = publishPlan({
      root: V1_SITE,
      configPath: path.join(V1_SITE, "atlas.config.json"),
      scratchDir: "/scratch",
    });
    expect(runs(plan)).toEqual([
      "tsx scripts/atlas/snapshot-baseline.ts",
      "tsx scripts/build-atlas.ts --player --strict --config atlas.config.json",
      "vite build",
      "tsx scripts/atlas/publish-orchestrator.ts --config atlas.config.json",
    ]);
    expect(plan.some((s) => s.stage || s.clean)).toBe(false);
    // The site build sees no campaign public dir, whatever the caller's env holds.
    const site = plan.find((s) => s.run?.[0] === "vite")!;
    expect(site.env).toEqual({
      [CAMPAIGN_PUBLIC_DIR_ENV]: undefined,
      [CHARACTER_KEYS_VARIABLE]: undefined,
    });
  });
});

describe("publishPlan: v2 content", () => {
  it("builds every campaign's store, then a site per campaign from its own store, then scans", () => {
    const { root, configPath } = v2Root();
    const scratch = "/scratch";
    const plan = publishPlan({ root, configPath, scratchDir: scratch });
    expect(runs(plan)).toEqual([
      "tsx scripts/build-atlas.ts --player --strict --config atlas.next.config.json",
      // dist: the build still writes it and the deploy uploads it (R-15's legacy pair).
      "vite build",
      "vite build --mode production --outDir dist-campaigns/a --emptyOutDir",
      "vite build --mode production --outDir dist-campaigns/b --emptyOutDir",
      "tsx scripts/atlas/publish-orchestrator.ts --config atlas.next.config.json",
    ]);
    // No snapshot: the editor's diff baseline is public/atlas, v1's.
    expect(runs(plan).some((r) => r.includes("snapshot"))).toBe(false);
    // Stale campaign sites go before anything is built.
    expect(plan[0].clean).toBe(path.join(root, "dist-campaigns"));

    for (const id of ["a", "b"]) {
      const stageAt = plan.findIndex((s) => s.stage?.campaign === id);
      const build = plan.findIndex((s) => s.run?.includes(`dist-campaigns/${id}`));
      expect(stageAt).toBeGreaterThan(0);
      expect(build).toBe(stageAt + 1);
      const stage = plan[stageAt].stage!;
      expect(stage.storeDir).toBe(path.join(root, ".atlas-campaigns", id, "atlas"));
      expect(stage.publicDir).toBe(path.join(root, "public"));
      expect(stage.dest).toBe(path.join(scratch, id));
      // The site build reads that staged dir, as a player build.
      expect(plan[build].env).toEqual({
        [CAMPAIGN_PUBLIC_DIR_ENV]: stage.dest,
        INCLUDE_EDITOR: undefined,
        // Its page is made from the locked text: the players' keys stay out (R-105).
        [CHARACTER_KEYS_VARIABLE]: undefined,
      });
    }
    // The legacy site build sees no campaign public dir.
    const legacy = plan.find((s) => s.run?.join(" ") === "vite build")!;
    expect(legacy.env).toEqual({ [CAMPAIGN_PUBLIC_DIR_ENV]: undefined });
  });

  it("stamps each campaign site last, after the scans, naming the scans that ran on it (R-42)", () => {
    const { root, configPath } = v2Root();
    const plan = publishPlan({ root, configPath, scratchDir: "/scratch" });
    const scansAt = plan.findIndex((s) => s.run?.includes("scripts/atlas/publish-orchestrator.ts"));
    // The only step after the scans; clean (first) removed every old stamp.
    expect(plan.findIndex((s) => s.stamp)).toBe(plan.length - 1);
    expect(scansAt).toBe(plan.length - 2);
    // The scans step hashes every site right before it runs.
    expect(plan[scansAt].digest).toEqual([
      path.join(root, "dist-campaigns", "a"),
      path.join(root, "dist-campaigns", "b"),
    ]);
    expect(plan[plan.length - 1].scanContext).toMatchObject({ root, configPath });
    const stamp = plan[plan.length - 1].stamp!;
    expect(stamp.map((s) => [s.campaign, s.siteDir])).toEqual([
      ["a", path.join(root, "dist-campaigns", "a")],
      ["b", path.join(root, "dist-campaigns", "b")],
    ]);
    for (const s of stamp) {
      // This site's own scans, the content-wide ones, and never another campaign's.
      expect(s.scans).toContain(`check-player-secrets dist-campaigns/${s.campaign}`);
      expect(s.scans.some((l) => l.startsWith("check-campaign-isolation"))).toBe(true);
      const other = s.campaign === "a" ? "b" : "a";
      expect(s.scans.some((l) => l.includes(`dist-campaigns/${other}`))).toBe(false);
    }
  });

  it("writes no stamp for v1 content (atlas:serve:next serves only v2 sites)", () => {
    const plan = publishPlan({
      root: V1_SITE,
      configPath: path.join(V1_SITE, "atlas.config.json"),
      scratchDir: "/scratch",
    });
    expect(plan.some((s) => s.stamp)).toBe(false);
  });

  describe("runPlan: a clean publish stamps, a failed one leaves none (R-42)", () => {
    /** The plan with a fake build: each site build writes a small site. */
    async function publish(scansExit: number, duringScans?: (root: string) => void, config = {}) {
      const { root, configPath } = v2Root(config);
      const sites = path.join(root, "dist-campaigns");
      write(path.join(root, "dist", "index.html"), "an old site");
      // An old site and stamp from an earlier publish.
      write(path.join(sites, "a", "atlas", "atlas.json"), "old");
      write(path.join(sites, "a.scans-passed.json"), "{}");
      const plan = publishPlan({ root, configPath, scratchDir: tmp("scratch") });
      const ran: string[] = [];
      const spawn = (step: PublishStep): number => {
        ran.push(step.label);
        const outDir = step.run![step.run!.indexOf("--outDir") + 1];
        if (step.run!.includes("--outDir")) {
          const id = path.basename(outDir);
          write(path.join(root, outDir, "index.html"), `site ${id}`);
          write(path.join(root, outDir, "atlas", "atlas.json"), `{"campaign":{"id":"${id}"}}`);
        }
        if (step.label === "scans") {
          duringScans?.(root);
          return scansExit;
        }
        return 0;
      };
      const log = { log: () => {}, error: () => {} };
      let code: number;
      try {
        code = await runPlan(plan, { spawn, stage: () => {}, log });
      } catch (e) {
        code = -1;
        ran.push(`threw: ${(e as Error).message}`);
      }
      return { root, sites, code, ran };
    }

    it("writes a valid stamp per site once the scans exit 0", async () => {
      const { sites, code, ran } = await publish(0);
      expect(code).toBe(0);
      expect(ran.at(-1)).toBe("scans");
      for (const id of ["a", "b"]) {
        expect(stampProblem(id, path.join(sites, id))).toBeNull();
      }
    });

    it("stamps with the content from before the build, not what it became meanwhile (R-88)", async () => {
      const digest = (root: string) =>
        contentDigest(path.join(root, "content"), path.join(root, "atlas.next.config.json"));
      const same = await publish(0);
      expect(contentProblem(path.join(same.sites, "a"), digest(same.root))).toBeNull();
      const changed = await publish(0, (root) => write(path.join(root, "content", "new.md")));
      expect(contentProblem(path.join(changed.sites, "a"), digest(changed.root))).toMatch(
        /changed/,
      );
    });

    it("writes none, and leaves no old one, when the scans exit 1", async () => {
      const { sites, code } = await publish(1);
      expect(code).toBe(1);
      for (const id of ["a", "b"]) {
        expect(fs.existsSync(stampPathFor(path.join(sites, id)))).toBe(false);
      }
    });

    it("writes dist as the scanned site plus 404.html, and none when a scan fails (R-67)", async () => {
      const ok = await publish(0, undefined, { pagesCampaign: "b" });
      expect(ok.code).toBe(0);
      const dist = path.join(ok.root, "dist");
      expect(filesUnder(dist)).toEqual(["404.html", "atlas/atlas.json", "index.html"]);
      expect(fs.readFileSync(path.join(dist, "index.html"), "utf8")).toBe("site b");
      expect(fs.readFileSync(path.join(dist, "404.html"), "utf8")).toBe("site b");

      const failed = await publish(1, undefined, { pagesCampaign: "b" });
      expect(failed.code).toBe(1);
      expect(fs.existsSync(path.join(failed.root, "dist"))).toBe(false);
    });

    it("writes none when a site changes while the scans run", async () => {
      const { sites, code, ran } = await publish(0, (root) =>
        write(path.join(root, "dist-campaigns", "b", "atlas", "dm.png"), "dm"),
      );
      expect(code).toBe(-1);
      expect(ran.at(-1)).toMatch(/b: .*changed while the scans ran/);
      for (const id of ["a", "b"]) {
        expect(fs.existsSync(stampPathFor(path.join(sites, id)))).toBe(false);
      }
    });
  });

  describe("pagesCampaign: one campaign's site becomes dist (R-67)", () => {
    it("removes dist first, builds no plain site, and copies the stamped site last", () => {
      const { root, configPath } = v2Root({ pagesCampaign: "a" });
      const plan = publishPlan({ root, configPath, scratchDir: "/scratch" });
      expect(runs(plan)).toEqual([
        "tsx scripts/build-atlas.ts --player --strict --config atlas.next.config.json",
        "vite build --mode production --outDir dist-campaigns/a --emptyOutDir",
        "vite build --mode production --outDir dist-campaigns/b --emptyOutDir",
        "tsx scripts/atlas/publish-orchestrator.ts --config atlas.next.config.json",
      ]);
      expect(plan.filter((s) => s.clean).map((s) => s.clean)).toEqual([
        path.join(root, "dist-campaigns"),
        path.join(root, "dist"),
      ]);
      expect(plan.at(-2)!.stamp).toBeDefined();
      expect(plan.at(-1)!.pages).toEqual({
        campaign: "a",
        siteDir: path.join(root, "dist-campaigns", "a"),
        dest: path.join(root, "dist"),
      });
    });

    it("refuses a campaign the content doesn't have", () => {
      const { root, configPath } = v2Root({ pagesCampaign: "nobody" });
      expect(() => publishPlan({ root, configPath, scratchDir: "/s" })).toThrow(/pagesCampaign/);
    });

    it("leaves the plain chain as it is without it", () => {
      const { root, configPath } = v2Root();
      expect(publishPlan({ root, configPath, scratchDir: "/s" }).some((s) => s.pages)).toBe(false);
    });
  });

  it("fails closed on content it can't load", () => {
    const root = tmp("broken");
    const configPath = path.join(root, "atlas.config.json");
    fs.writeFileSync(configPath, JSON.stringify({ contentRoot: "missing", outputDir: "x" }));
    expect(() => publishPlan({ root, configPath, scratchDir: "/s" })).toThrow();
  });
});

/** The app's static files, as public/ holds them. */
function writeStatic(pub: string) {
  for (const f of CAMPAIGN_SITE_STATIC_FILES) write(path.join(pub, f));
}

describe("stageCampaignPublicDir", () => {
  it("allows exactly the app's static files in public/ today", () => {
    const pub = path.join(ROOT, "public");
    const today = filesUnder(pub).filter(
      (f) => !f.startsWith("atlas/") && !f.endsWith(".DS_Store"),
    );
    expect(today).toEqual([...CAMPAIGN_SITE_STATIC_FILES].sort());
  });

  it("fails on a file in public/ it does not know, and copies no .DS_Store", () => {
    const root = tmp("stray");
    const pub = path.join(root, "public");
    writeStatic(pub);
    write(path.join(pub, ".DS_Store"));
    write(path.join(pub, "icons", ".DS_Store"));
    const store = path.join(root, "store", "atlas");
    write(path.join(store, "atlas.json"));
    const dest = path.join(root, "d");
    stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest });
    expect(filesUnder(dest).filter((f) => f.includes(".DS_Store"))).toEqual([]);

    write(path.join(pub, "secret.txt"));
    expect(() => stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest })).toThrow(
      /secret\.txt/,
    );
    fs.rmSync(path.join(pub, "secret.txt"));
    write(path.join(pub, "icons", "dm-map.png"));
    expect(() => stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest })).toThrow(
      /icons\/dm-map\.png/,
    );
  });

  it("fails when an allowed static file is missing", () => {
    const root = tmp("missing-static");
    const pub = path.join(root, "public");
    writeStatic(pub);
    fs.rmSync(path.join(pub, "robots.txt"));
    const store = path.join(root, "store", "atlas");
    write(path.join(store, "atlas.json"));
    expect(() =>
      stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest: path.join(root, "d") }),
    ).toThrow(/robots\.txt/);
  });

  it("holds the app's static files and this campaign's store as atlas/, nothing else", () => {
    const root = tmp("stage");
    const pub = path.join(root, "public");
    writeStatic(pub);
    write(path.join(pub, "atlas", "atlas.json"), "v1");
    write(path.join(pub, "atlas", ".last-published.json"), "v1");
    write(path.join(pub, "atlas", "assets", "maps", "v1.webp"));
    const stores = path.join(root, ".atlas-campaigns");
    write(path.join(stores, "a", "atlas", "atlas.json"), "a");
    write(path.join(stores, "a", "atlas", "search-index.json"), "[]");
    write(path.join(stores, "a", "atlas", "assets", "maps", "0123456789abcdef.png"));
    write(path.join(stores, "a", "must-not-ship.json"), "{}");
    write(path.join(stores, "b", "atlas", "atlas.json"), "b");
    write(path.join(stores, "b", "atlas", "assets", "maps", "fedcba9876543210.png"));

    const dest = path.join(root, "staged", "a");
    stageCampaignPublicDir({
      publicDir: pub,
      storeDir: path.join(stores, "a", "atlas"),
      dest,
    });
    expect(filesUnder(dest)).toEqual(
      [
        "atlas/assets/maps/0123456789abcdef.png",
        "atlas/atlas.json",
        "atlas/search-index.json",
        ...CAMPAIGN_SITE_STATIC_FILES,
      ].sort(),
    );
    expect(fs.readFileSync(path.join(dest, "atlas", "atlas.json"), "utf8")).toBe("a");
  });

  it("replaces an earlier staging whole", () => {
    const root = tmp("restage");
    const pub = path.join(root, "public");
    writeStatic(pub);
    const store = path.join(root, "store", "atlas");
    write(path.join(store, "atlas.json"));
    const dest = path.join(root, "staged");
    write(path.join(dest, "atlas", "stale.json"));
    stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest });
    expect(filesUnder(dest)).toEqual(["atlas/atlas.json", ...CAMPAIGN_SITE_STATIC_FILES].sort());
  });

  it("refuses a store with no atlas.json and copies no link", () => {
    const root = tmp("nostore");
    const pub = path.join(root, "public");
    writeStatic(pub);
    const store = path.join(root, "store", "atlas");
    fs.mkdirSync(store, { recursive: true });
    expect(() =>
      stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest: path.join(root, "d") }),
    ).toThrow(/atlas\.json/);

    write(path.join(store, "atlas.json"));
    linkDir(pub, path.join(store, "linked"));
    expect(() =>
      stageCampaignPublicDir({ publicDir: pub, storeDir: store, dest: path.join(root, "d") }),
    ).toThrow(/link/);
  });
});

describe("sitePublicDir (vite.config's publicDir)", () => {
  it("is public/ unless a campaign public dir is given", () => {
    expect(sitePublicDir({}, false)).toBe("public");
    expect(sitePublicDir({ [CAMPAIGN_PUBLIC_DIR_ENV]: "/s/a" }, false)).toBe("/s/a");
  });
  it("refuses a campaign public dir in an editor build", () => {
    expect(() => sitePublicDir({ [CAMPAIGN_PUBLIC_DIR_ENV]: "/s/a" }, true)).toThrow(/editor/);
  });
});
