#!/usr/bin/env tsx
/**
 * `npm run atlas:publish [-- --config <file>]` (R-19): runs `publishPlan`.
 *
 *   npm run atlas:publish                                  v1: public/atlas, dist
 *   npm run atlas:publish -- --config <v2 config>   v2: every campaign
 *
 * Fails closed: the first step that fails (a campaign's player build, its
 * site build, staging, any scan) stops the publish with a non-zero exit.
 * v2: first what `publishStart.ts` does: "Recently revealed" in the content
 * folder is brought up to date, and put back when the publish fails.
 * v2: after every scan passed, each campaign site gets its scans-passed
 * stamp (R-42), the proof `atlas:serve:next` requires.
 * Local only: no workflow runs the v2 form (`publish-atlas.yml` runs the v1
 * steps itself and uploads `dist/`).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parsePublishArgs,
  publishPlan,
  runPlan,
  toolArgv,
  type PublishStep,
} from "./publishPlan.js";
import { startPublish } from "./publishStart.js";

async function main(): Promise<number> {
  const root = process.cwd();
  let configPath: string;
  try {
    configPath = path.resolve(root, parsePublishArgs(process.argv.slice(2)).configPath);
  } catch (e) {
    console.error(`publish: ${(e as Error).message}`);
    return 1;
  }
  if (!fs.existsSync(configPath)) {
    console.error(`publish: config not found at ${configPath}`);
    return 1;
  }
  let putBack = () => {};
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-publish-"));
  try {
    const plan = publishPlan({ root, configPath, scratchDir: scratch });
    const spawn = (step: PublishStep): number => {
      const env = { ...process.env };
      for (const [k, v] of Object.entries(step.env ?? {})) {
        if (v === undefined) delete env[k];
        else env[k] = v;
      }
      const res = spawnSync(process.execPath, toolArgv(step.run!, root), {
        cwd: root,
        env,
        stdio: "inherit",
      });
      if (res.status === null) console.error(`publish: ${step.label} killed by ${res.signal}`);
      return res.status ?? 1;
    };
    // Only v2 content has a site for each campaign.
    if (plan.some((s) => s.stage)) {
      const start = await startPublish(root, configPath);
      for (const why of start.stop) console.error(`publish: ${why}`);
      if (start.stop.length > 0) return 13;
      putBack = start.putBack;
    }
    const code = await runPlan(plan, { spawn });
    if (code !== 0) return code;
    putBack = () => {};
    console.log(`\npublish: done (${path.relative(root, configPath)})`);
    return 0;
  } catch (e) {
    console.error(`publish: ${(e as Error).message}`);
    return 1;
  } finally {
    putBack();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

main().then((code) => process.exit(code));
