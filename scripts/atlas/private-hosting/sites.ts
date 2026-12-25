/**
 * Which campaign goes to which private address (H-01, ADR-0007).
 *
 * `atlas.sites.json` maps a campaign id to its Cloudflare Pages project. It
 * holds no secret. `deployableSite` is the one gate before an upload: it
 * takes a campaign id, never a folder, and gives back a site only when every
 * scan passed on the bytes that are there now.
 */
import fs from "node:fs";
import path from "node:path";
import { scanTasks } from "../scanRegistry.js";
import { scanLabelsFor } from "../publishPlan.js";
import { stampPathFor, type ScansStamp } from "../scansStamp.js";
import { planServe, PUBLISH_COMMAND, siteLeaks } from "../serveCampaigns.js";

export const SITES_FILE = "atlas.sites.json";

/** A Pages project name: 1 to 58 lowercase letters, digits and hyphens, no hyphen at either end. */
const PROJECT_NAME = /^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$/;

/** The upload is refused; the message says why, in words for the DM. */
export class DeployRefusal extends Error {}

const refuse = (why: string): never => {
  throw new DeployRefusal(why);
};

/** Campaign id to project name. Refuses a bad name, and one project for two campaigns. */
export function readProjects(root: string): Map<string, string> {
  let projects: unknown;
  try {
    const text = fs.readFileSync(path.join(root, SITES_FILE), "utf8");
    projects = (JSON.parse(text) as { projects?: unknown } | null)?.projects;
  } catch (e) {
    return refuse(`${SITES_FILE} can't be read (${(e as Error).message})`);
  }
  if (!projects || typeof projects !== "object" || Array.isArray(projects)) {
    return refuse(`${SITES_FILE} has no "projects" list`);
  }
  const out = new Map<string, string>();
  for (const [campaign, project] of Object.entries(projects)) {
    if (typeof project !== "string" || !PROJECT_NAME.test(project)) {
      return refuse(
        `${SITES_FILE}: ${JSON.stringify(project)} can't be a project name. Use lowercase letters, digits and hyphens`,
      );
    }
    if ([...out.values()].includes(project)) {
      return refuse(
        `${SITES_FILE}: two campaigns share the project "${project}". Each needs its own, or one group could open the other's site`,
      );
    }
    out.set(campaign, project);
  }
  return out;
}

export function projectFor(root: string, campaign: string): string {
  return (
    readProjects(root).get(campaign) ??
    refuse(`${SITES_FILE} names no project for the campaign "${campaign}"`)
  );
}

export interface DeployableSite {
  campaign: string;
  name: string;
  project: string;
  /** `dist-campaigns/<id>`, absolute. */
  siteDir: string;
  /** The stamp's hash of the whole site: what an upload must still match. */
  digest: string;
}

/**
 * `campaign`'s built site, or a `DeployRefusal`: no project, not a campaign of
 * this content, a missing or old build of any campaign, no stamp, a stamp for
 * other bytes, a stamp from another list of scans, another campaign's data or
 * name in it.
 */
export function deployableSite({
  root,
  configPath,
  campaign,
}: {
  root: string;
  configPath: string;
  campaign: string;
}): DeployableSite {
  const project = projectFor(root, campaign);
  const configArg = path.relative(root, configPath).split(path.sep).join("/");
  let sites: ReturnType<typeof planServe>;
  try {
    sites = planServe({ root, configPath });
  } catch (e) {
    // The local server's own checks, which name the test world's publish command.
    const why = (e as Error).message.replace(/^serve: /, "");
    return refuse(why.replace(PUBLISH_COMMAND, `npm run atlas:publish -- --config ${configArg}`));
  }
  const site = sites.find((s) => s.id === campaign);
  if (!site) return refuse(`"${campaign}" is not a campaign of ${configArg}`);

  // `planServe` found the stamp valid for the site as it is now.
  const stamp = JSON.parse(fs.readFileSync(stampPathFor(site.siteDir), "utf8")) as ScansStamp;
  const contentRoot = (JSON.parse(fs.readFileSync(configPath, "utf8")) as { contentRoot: string })
    .contentRoot;
  const contentDir = path.resolve(path.dirname(configPath), contentRoot);
  const scans = scanLabelsFor(scanTasks({ root, configPath, contentDir }), campaign);
  if (JSON.stringify(scans) !== JSON.stringify(stamp.scans)) {
    return refuse(`${campaign}: the site was checked with another list of scans. Publish it again`);
  }
  const atlas = JSON.parse(
    fs.readFileSync(path.join(site.siteDir, "atlas", "atlas.json"), "utf8"),
  ) as { campaign?: { id?: unknown; name?: unknown } };
  // The name too: the test world and the real one both have a `main`, and share `dist-campaigns/`.
  if (atlas.campaign?.id !== campaign || atlas.campaign.name !== site.name) {
    return refuse(`${campaign}: the built site holds another campaign's atlas`);
  }
  const leaks = siteLeaks(site, sites);
  if (leaks.length > 0) {
    return refuse(`${campaign}: the site holds what it must not:\n  ${leaks.join("\n  ")}`);
  }
  return { campaign, name: site.name, project, siteDir: site.siteDir, digest: stamp.site };
}
