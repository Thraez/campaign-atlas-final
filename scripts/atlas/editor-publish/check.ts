/**
 * The publish check (E12): what changes for each campaign's players, and the
 * whole chain of `npm run atlas:publish:next` (`publishPlan`), one child
 * process at a time. Only a check whose every step passed lets the DM publish,
 * and only while the content is still what was checked.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { campaignChanges } from "../../../src/atlas/publish/campaignChanges";
import type { CampaignChanges, Finding } from "../../../src/editor/publish/types";
import { publishPlan, runPlan, toolArgv, type PublishStep } from "../publishPlan";
import { siteDigest, stampProblem } from "../scansStamp";
import { runChild, type RunChild } from "./child";
import { configPathOf, readContent, type Content } from "./content";
import { explainBuild, hiddenLinkWarnings } from "./explain";
import { JobFailure, type JobControl } from "./jobs";
import { previewDirOf } from "./preview";
import { publishedStores, readStore, type Published } from "./published";
import { runScans } from "./scans";
import { publishWarnings } from "./warnings";

interface GreenCheck {
  root: string;
  /** Digest of the content folder that was checked. */
  content: string;
  sites: { campaign: string; siteDir: string }[];
}

let green: GreenCheck | null = null;

/** Why what is on disk now can't be published, or null. The digest is the one that passed. */
export function notChecked(root: string, contentRoot: string): string | null {
  if (!green || green.root !== root) return "Run the check first.";
  if (siteDigest(contentRoot) !== green.content) {
    return "The atlas changed after it was checked. Check it again.";
  }
  if (green.sites.some((s) => stampProblem(s.campaign, s.siteDir) !== null)) {
    return "The checked sites aren't there any more. Check again.";
  }
  return null;
}

export const forgetCheck = () => {
  green = null;
};

const READ = "Read the atlas";
const COMPARE = "Look up what is published now";

/** A step of the plan as the DM reads it. */
function labelOf(step: PublishStep, content: Content): string {
  const nameOf = (id: string) => content.campaigns.find((c) => c.id === id)?.name ?? id;
  if (step.clean) return "Clear the last check";
  if (step.label.startsWith("pages site (dist)")) return "Prepare the site that goes online";
  if (step.stamp) return "Mark the sites as checked";
  if (step.stage) return `Build the site of ${nameOf(step.stage.campaign)}`;
  const site = /^site build dist-campaigns\/(.+)$/.exec(step.label);
  if (site) return `Build the site of ${nameOf(site[1])}`;
  if (step.label === "player build") return "Build what the players get";
  if (step.label === "scans") return "Safety checks on every campaign";
  if (step.label === "site build (dist)") return "Build the site that is online now";
  return step.label;
}

export interface CheckDeps {
  run?: RunChild;
  plan?: typeof publishPlan;
  stage?: Parameters<typeof runPlan>[1]["stage"];
  published?: (content: Content, dir: string, signal: AbortSignal) => Promise<Published>;
}

export async function runCheck(
  c: JobControl,
  root: string,
  { run = runChild, plan = publishPlan, stage, published = publishedStores }: CheckDeps = {},
): Promise<void> {
  green = null;
  c.plan([READ]);
  c.step(READ);
  const content = readContent(root);
  const check = (c.job.check = { warnings: publishWarnings(content), campaigns: null });
  const online = content.cfg.pagesCampaign;
  if (online !== undefined && !content.campaigns.some((x) => x.id === online)) {
    throw new JobFailure([
      {
        message: `The campaign "${online}", whose site is the one online, isn't in the atlas any more. Bring it back with Earlier versions, or choose another campaign in the settings file.`,
        detail: `"pagesCampaign": "${online}"`,
        file: path.basename(configPathOf(root)),
      },
    ]);
  }
  const digest = siteDigest(content.cfg.contentRoot);
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-publish-"));
  try {
    const steps = plan({ root, configPath: configPathOf(root), scratchDir });
    const label = (s: PublishStep) => labelOf(s, content);
    c.plan([...new Set([COMPARE, ...steps.map(label)])]);
    c.step(COMPARE);
    const before = await published(content, previewDirOf(root), c.signal);

    const stores = new Map(
      steps.flatMap((s) => (s.stage ? [[s.stage.campaign, s.stage.storeDir]] : [])),
    );
    const spawn = async (step: PublishStep): Promise<number> => {
      const argv = toolArgv(step.run!, root);
      if (step.label === "scans") {
        await runScans(c, content, argv, run);
        return 0;
      }
      const { code, lines } = await run(argv, { cwd: root, signal: c.signal, env: step.env });
      if (step.label === "player build") {
        if (code !== 0) throw new JobFailure(explainBuild(content, code, lines));
        check.warnings.push(
          ...hiddenLinkWarnings(content, lines),
          ...goneCampaigns(before, content),
        );
        c.job.check = { ...check, ...changesSince(before, content, stores) };
      } else if (code !== 0) {
        throw new JobFailure([
          {
            message: "A player site can't be built. This is a fault in the app, not in your atlas.",
            detail: lines.slice(-10).join("\n").trim(),
          },
        ]);
      }
      return 0;
    };
    const code = await runPlan(steps, {
      spawn,
      ...(stage ? { stage } : {}),
      log: { log: () => {}, error: () => {} },
      onStep: (s) => c.step(label(s)),
    });
    if (code !== 0) throw new Error(`the publish ended with ${code}`);
    if (siteDigest(content.cfg.contentRoot) !== digest) {
      throw new JobFailure([
        { message: "The atlas changed while it was checked. Check it again." },
      ]);
    }
    const sites = steps.flatMap((s) => s.stamp ?? []);
    if (sites.length === 0) throw new Error("no site was checked");
    green = { root, content: digest, sites };
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

/** The campaigns that were published and aren't in the atlas now: nothing here takes their site down. */
function goneCampaigns(before: Published, content: Content): Finding[] {
  if (before.ok === false || !before.stores || !fs.existsSync(before.stores)) return [];
  const { stores } = before;
  return fs.readdirSync(stores).flatMap((id): Finding[] => {
    if (content.campaigns.some((c) => c.id === id)) return [];
    const was = readStore(stores, id);
    if (!was) return [];
    return [
      {
        message: `The campaign ${was.campaign?.name ?? id} is deleted. If its players have a site of their own, that stays online as it is until you take it down: docs/PRIVATE-HOSTING.md, part 10, says how.`,
      },
    ];
  });
}

function changesSince(before: Published, content: Content, stores: ReadonlyMap<string, string>) {
  if (before.ok === false) return { noComparison: before.why };
  const campaigns = content.campaigns.map(({ id, name }): CampaignChanges => {
    const was = readStore(before.stores, id);
    // `<out>/<id>/atlas`: the same layout both times.
    const store = stores.get(id);
    const now = store ? readStore(path.dirname(path.dirname(store)), id) : null;
    if (!now) throw new Error(`the build wrote nothing for ${id}`);
    return { id, name, isNew: was === null, changes: campaignChanges(was, now) };
  });
  return { campaigns };
}
