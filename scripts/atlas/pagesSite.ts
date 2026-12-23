/**
 * The one campaign's site GitHub Pages serves (R-67).
 *
 * The config's `pagesCampaign` names it. `atlas:publish` then builds no plain
 * `dist/` from `public/atlas/`; once every scan passed and the site is
 * stamped, it copies that site to `dist/`, the folder `publish-atlas.yml`
 * uploads, with `404.html` for the pages Pages has no file for. Without
 * `pagesCampaign` nothing here runs.
 */
import fs from "node:fs";
import path from "node:path";
import { siteDigest, stampProblem } from "./scansStamp.js";

/**
 * `pagesCampaign` of a config; null when it has none. Throws when it isn't a
 * campaign of the content: publishing must not fall back to another site.
 */
export function readPagesCampaign(cfg: object, campaigns: readonly string[]): string | null {
  const id = (cfg as { pagesCampaign?: unknown }).pagesCampaign;
  if (id === undefined) return null;
  if (typeof id !== "string" || !campaigns.includes(id)) {
    throw new Error(
      `pagesCampaign ${JSON.stringify(id)} is not a campaign of this v2 content ` +
        `(${campaigns.join(", ") || "none"})`,
    );
  }
  return id;
}

export interface PagesStep {
  campaign: string;
  siteDir: string;
  dest: string;
}

/** Replace `dest` with the stamped site, byte for byte, plus `404.html`. */
export function writePagesSite({ campaign, siteDir, dest }: PagesStep): void {
  const problem = stampProblem(campaign, siteDir);
  if (problem) throw new Error(`pages: ${problem}`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(siteDir, dest, { recursive: true });
  if (siteDigest(dest) !== siteDigest(siteDir)) {
    fs.rmSync(dest, { recursive: true, force: true });
    throw new Error(`pages: ${dest} is not the site the scans passed on`);
  }
  fs.copyFileSync(path.join(dest, "index.html"), path.join(dest, "404.html"));
}
