#!/usr/bin/env tsx
/**
 * Every scan of the publish, on one campaign's preview (E11): the store and the
 * site the new editor built in its own folder, not `dist-campaigns/`.
 *
 * `tsx scripts/atlas/preview-scan.ts <config> <campaign> <store dir> <site dir>`
 */
import fs from "node:fs";
import path from "node:path";
import { mustNotShipPath } from "./build/campaignStore.js";
import { scanTasks, type CampaignArtifact } from "./scanRegistry.js";
import { runReported } from "./scanReport.js";

async function main([config, campaign, store, site]: string[]): Promise<number> {
  if (!config || !campaign || !store || !site) {
    console.error("preview-scan: needs a config, a campaign, a store dir and a site dir");
    return 1;
  }
  const root = process.cwd();
  const configPath = path.resolve(root, config);
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8")) as { contentRoot: string };
  const contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);
  const artifact = (dir: string, layout: CampaignArtifact["layout"]): CampaignArtifact => ({
    campaign,
    label: path.relative(root, dir).split(path.sep).join("/"),
    dir,
    layout,
    mustNotShip: mustNotShipPath(path.resolve(root, store)),
  });
  const artifacts = [
    artifact(path.resolve(root, store), "store"),
    artifact(path.resolve(root, site), "built-site"),
  ];
  return runReported(scanTasks({ root, configPath, contentDir }, artifacts));
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`preview-scan: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  },
);
