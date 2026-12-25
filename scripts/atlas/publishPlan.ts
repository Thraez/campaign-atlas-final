/**
 * What `atlas:publish` runs, for one config (R-19, ADR-0004).
 *
 * v1 content (`atlas.config.json`) is today's chain: snapshot the editor's
 * diff baseline, the strict player build into `public/atlas/`, one Vite site
 * build into `dist/`, then the scan registry. So `publish-atlas.yml` and the
 * gate need no change.
 *
 * v2 content (a v2 config): the strict player build writes every
 * campaign's store (`<outputDir>/<id>/atlas/`, R-17); the plain site build
 * still writes `dist/` (R-15 scans it as the `(legacy)` pair, and the deploy
 * uploads it); then, per campaign, a public dir is staged holding the app's
 * static files and that campaign's store only (`stageCampaignPublicDir`), and
 * a player-mode Vite build turns it into `dist-campaigns/<id>/`. Last, the
 * registry runs every scan over every campaign's store and site, R-17b's
 * isolation scan included. Any step that fails stops the publish. Only after
 * the scans pass does the last step write each site's scans-passed stamp
 * (R-42, `scansStamp.ts`), which `atlas:serve:next` requires, for sites
 * unchanged since the hashes taken right before the scans; the first step
 * removes `dist-campaigns/`, old stamps with it, so a failed or partial
 * publish leaves none.
 *
 * With `pagesCampaign` in a v2 config (R-67) there is no plain site build:
 * `dist/` is removed first and, after the stamps, written as a copy of that
 * campaign's site (`pagesSite.ts`).
 *
 * The campaigns and their dirs come from the scan registry's
 * `campaignArtifacts`, so the publish builds exactly the dirs the scans read.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  LEGACY_OUTPUT,
  campaignArtifacts,
  scanTasks,
  type ScanContext,
  type ScanTask,
} from "./scanRegistry.js";
import {
  contentDigest,
  digestSite,
  stampSites,
  type SiteDigests,
  type StampEntry,
} from "./scansStamp.js";
import { CHARACTER_KEYS_VARIABLE } from "../../src/atlas/secrets/characterKeysFile.js";
import { CAMPAIGN_PUBLIC_DIR_ENV } from "./campaignSitePublicDir.js";
import { STORE_DIR } from "./build/campaignStore.js";
import { writePagesSite, type PagesStep } from "./pagesSite.js";

export const DEFAULT_CONFIG = "atlas.config.json";

/** One step. `run` is `["tsx", script, ...args]` or `["vite", ...args]`, run from the root. */
export interface PublishStep {
  label: string;
  run?: string[];
  /** Env overrides for `run`; `undefined` removes the var. */
  env?: Record<string, string | undefined>;
  /** Stage a campaign's public dir before its site build. */
  stage?: { campaign: string; publicDir: string; storeDir: string; dest: string };
  /** Remove this dir (generated output) before anything is built. */
  clean?: string;
  /** Hash these site dirs right before this step runs (the scans; R-42). */
  digest?: string[];
  /** Write each site's scans-passed stamp (R-42). Planned only after the scans. */
  stamp?: StampEntry[];
  /** With `stamp`: where to list the scans again at stamp time. */
  scanContext?: ScanContext;
  /** Copy this stamped site to the folder GitHub Pages serves (R-67). Planned only after the stamps. */
  pages?: PagesStep;
}

/** Node's arguments for a step's `run`: no `npx` and no shell, so no stray process on Windows. */
export function toolArgv(run: readonly string[], root: string): string[] {
  const [tool, script, ...rest] = run;
  if (tool === "tsx") return ["--import", "tsx", path.join(root, script), ...rest];
  if (tool === "vite") {
    const pkg = createRequire(path.join(root, "package.json")).resolve("vite/package.json");
    return [path.join(path.dirname(pkg), "bin", "vite.js"), script, ...rest];
  }
  throw new Error(`publish: unknown tool ${tool}`);
}

/** The labels of the scans the orchestrator runs on `campaign`'s site. */
export function scanLabelsFor(tasks: ScanTask[], campaign: string): string[] {
  return tasks
    .filter((t) => t.campaign === undefined || t.campaign === campaign)
    .map((t) => t.label);
}

/** `--config <file>` (default `atlas.config.json`); anything else is refused. */
export function parsePublishArgs(argv: string[]): { configPath: string } {
  let configPath = DEFAULT_CONFIG;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--config") {
      const v = argv[++i];
      if (!v) throw new Error("--config needs a file");
      configPath = v;
    } else if (a.startsWith("--config=")) configPath = a.slice("--config=".length);
    else throw new Error(`unknown argument ${JSON.stringify(a)}`);
  }
  return { configPath };
}

const posix = (p: string) => p.split(path.sep).join("/");

/**
 * The steps for `configPath`. Throws when the config or content can't be
 * loaded (the registry's own check), so nothing is built from a guess.
 * `scratchDir` holds the staged public dirs, one per campaign.
 */
export function publishPlan({
  root,
  configPath,
  scratchDir,
}: {
  root: string;
  configPath: string;
  scratchDir: string;
}): PublishStep[] {
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8")) as {
    contentRoot: string;
    pagesCampaign?: string;
  };
  const contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);
  const artifacts = campaignArtifacts({ root, configPath, contentDir });
  const configArg = posix(path.relative(root, configPath));

  const playerBuild: PublishStep = {
    label: "player build",
    run: ["tsx", "scripts/build-atlas.ts", "--player", "--strict", "--config", configArg],
  };
  const legacySite: PublishStep = {
    label: "site build (dist)",
    run: ["vite", "build"],
    env: { [CAMPAIGN_PUBLIC_DIR_ENV]: undefined, [CHARACTER_KEYS_VARIABLE]: undefined },
  };
  const scans: PublishStep = {
    label: "scans",
    run: ["tsx", "scripts/atlas/publish-orchestrator.ts", "--config", configArg],
  };

  // Only v2 campaigns have a must-not-ship file (the registry's own marker).
  const v2 = artifacts.filter((a) => a.mustNotShip && a.campaign !== LEGACY_OUTPUT);
  if (v2.length === 0) {
    return [
      { label: "snapshot", run: ["tsx", "scripts/atlas/snapshot-baseline.ts"] },
      playerBuild,
      legacySite,
      scans,
    ];
  }

  const sitesRoot = path.join(root, "dist-campaigns");
  const sites = v2.filter((a) => a.layout === "built-site");
  // The scans the orchestrator runs: a site's stamp names its own, those on
  // its store, and the content-wide ones (isolation, vault content).
  const scanContext = { root, configPath, contentDir };
  const tasks = scanTasks(scanContext);
  const stamp: PublishStep = {
    label: "stamp scans-passed",
    stamp: sites.map((site) => ({
      campaign: site.campaign,
      siteDir: site.dir,
      scans: scanLabelsFor(tasks, site.campaign),
    })),
    scanContext,
  };
  const perCampaign = sites.flatMap((site): PublishStep[] => {
    const store = path.join(path.dirname(site.mustNotShip!), STORE_DIR);
    const dest = path.join(scratchDir, site.campaign);
    return [
      {
        label: `stage ${site.campaign}`,
        stage: {
          campaign: site.campaign,
          publicDir: path.join(root, "public"),
          storeDir: store,
          dest,
        },
      },
      {
        label: `site build ${site.label}`,
        run: [
          "vite",
          "build",
          "--mode",
          "production",
          "--outDir",
          posix(path.relative(root, site.dir)),
          "--emptyOutDir",
        ],
        env: {
          [CAMPAIGN_PUBLIC_DIR_ENV]: dest,
          INCLUDE_EDITOR: undefined,
          // Only the player build and the scans need the players' keys (R-105).
          [CHARACTER_KEYS_VARIABLE]: undefined,
        },
      },
    ];
  });
  // The registry checked it: a campaign of this content, so one of `sites`.
  const pagesSite = sites.find((s) => s.campaign === cfg.pagesCampaign);
  const dist = path.join(root, "dist");
  return [
    { label: "clean dist-campaigns", clean: sitesRoot },
    ...(pagesSite ? [{ label: "clean dist", clean: dist }] : []),
    playerBuild,
    ...(pagesSite ? [] : [legacySite]),
    ...perCampaign,
    { ...scans, digest: sites.map((s) => s.dir) },
    stamp,
    ...(pagesSite
      ? [
          {
            label: `pages site (dist) from ${pagesSite.label}`,
            pages: { campaign: pagesSite.campaign, siteDir: pagesSite.dir, dest: dist },
          },
        ]
      : []),
  ];
}

/**
 * Run `plan` in order; 0 when every step passed, else the failed step's exit
 * code. `spawn` runs a step's `run` (with its `env`) and returns its exit
 * status. A step with `digest` hashes those sites first; the stamp step
 * writes stamps only for sites whose hashes still match (`stampSites`), with
 * the hash the content had before the first step (`contentDigest`), and
 * only when the scans the registry lists now are the planned ones. Rejects
 * when staging or stamping fails, or when `onStep` throws (the editor's
 * Publish screen stops a run that way).
 */
export async function runPlan(
  plan: PublishStep[],
  {
    spawn,
    stage = stageCampaignPublicDir,
    log = console,
    onStep,
  }: {
    spawn: (step: PublishStep) => number | Promise<number>;
    stage?: typeof stageCampaignPublicDir;
    log?: Pick<Console, "log" | "error">;
    /** Told each step as it starts. */
    onStep?: (step: PublishStep) => void;
  },
): Promise<number> {
  const before = new Map<string, SiteDigests>();
  const from = plan.find((s) => s.stamp)?.scanContext;
  const content = from && contentDigest(from.contentDir, from.configPath);
  for (const step of plan) {
    onStep?.(step);
    log.log(`\npublish: ${step.label}`);
    if (step.clean) fs.rmSync(step.clean, { recursive: true, force: true });
    if (step.stage) stage(step.stage);
    for (const dir of step.digest ?? []) before.set(dir, digestSite(dir));
    if (step.run) {
      const status = await spawn(step);
      if (status !== 0) {
        log.error(`publish: ${step.label} failed (exit ${status})`);
        return status || 1;
      }
    }
    if (step.stamp) {
      if (!step.scanContext) throw new Error(`${step.label}: no scan context`);
      const tasks = scanTasks(step.scanContext);
      const files = stampSites({
        entries: step.stamp,
        before,
        scansNow: (campaign) => scanLabelsFor(tasks, campaign),
        content,
      });
      for (const f of files) log.log(`publish: stamped ${f}`);
    }
    if (step.pages) writePagesSite(step.pages);
  }
  return 0;
}

/**
 * The app's static files a campaign site copies from `public/` (posix, relative).
 * An allowlist: anything else in `public/` but `atlas/` (and macOS's
 * `.DS_Store`, never copied) fails the staging, so a stray file can't ship.
 * Add a file here when the app gains one.
 */
export const CAMPAIGN_SITE_STATIC_FILES: readonly string[] = [
  "favicon.ico",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "placeholder.svg",
  "robots.txt",
];

/**
 * Write `dest` (replacing it) as a campaign site's public dir: the
 * `CAMPAIGN_SITE_STATIC_FILES` from `publicDir`, then the campaign's store as
 * `atlas/`. Refuses a store without `atlas.json`, a file in `publicDir` the
 * list doesn't name, a listed file that is missing, and any link.
 */
export function stageCampaignPublicDir({
  publicDir,
  storeDir,
  dest,
}: {
  publicDir: string;
  storeDir: string;
  dest: string;
}): void {
  if (!fs.statSync(path.join(storeDir, "atlas.json"), { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`stage: ${storeDir} has no atlas.json, so it is not a built store`);
  }
  const noLinks = (src: string) => {
    if (fs.lstatSync(src).isSymbolicLink()) {
      throw new Error(`stage: ${src} is a link; a campaign site copies no link`);
    }
    return true;
  };
  const allowed = new Set(CAMPAIGN_SITE_STATIC_FILES);
  const unexpected: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (r === "atlas" || e.name === ".DS_Store") continue;
      noLinks(path.join(dir, e.name));
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (!allowed.has(r)) unexpected.push(r);
    }
  };
  walk(publicDir, "");
  const missing = CAMPAIGN_SITE_STATIC_FILES.filter(
    (r) => !fs.statSync(path.join(publicDir, r), { throwIfNoEntry: false })?.isFile(),
  );
  if (unexpected.length > 0 || missing.length > 0) {
    throw new Error(
      `stage: ${publicDir} is not the app's static files (CAMPAIGN_SITE_STATIC_FILES): ` +
        [
          ...unexpected.map((r) => `${r} is not on the list`),
          ...missing.map((r) => `${r} is missing`),
        ].join("; "),
    );
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const r of CAMPAIGN_SITE_STATIC_FILES) {
    fs.mkdirSync(path.dirname(path.join(dest, r)), { recursive: true });
    fs.copyFileSync(path.join(publicDir, r), path.join(dest, r));
  }
  fs.cpSync(storeDir, path.join(dest, "atlas"), { recursive: true, filter: noLinks });
}
