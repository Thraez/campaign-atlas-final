/**
 * Phase H's workflows (H-01, H-04): nothing is sent to a private address
 * unless somebody starts it, the token reaches one step only, and GitHub Pages
 * gets nothing once hosting is private.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: Record<string, unknown>;
  permissions: unknown;
  jobs: Record<string, { if?: string; env?: unknown; steps: Step[] }>;
}
const DIR = path.resolve(__dirname, "../../.github/workflows");
const read = (name: string) => fs.readFileSync(path.join(DIR, name), "utf8");
const load = (name: string) => yaml.load(read(name)) as Workflow;

describe("deploy-private.yml", () => {
  const wf = load("deploy-private.yml");
  const steps = wf.jobs.site.steps;

  it("starts by hand only, and only once the owner turned it on, from main", () => {
    expect(Object.keys(wf.on)).toEqual(["workflow_dispatch"]);
    expect(Object.keys(wf.jobs)).toEqual(["site"]);
    expect(wf.jobs.site.if).toBe(
      "${{ vars.PRIVATE_HOSTING == 'on' && github.ref == 'refs/heads/main' }}",
    );
    expect(wf.permissions).toEqual({ contents: "read" });
  });

  it("builds and scans before it sends, and a failed scan stops it", () => {
    const build = steps.findIndex((s) => s.run?.includes("npm run atlas:publish --"));
    const send = steps.findIndex((s) => s.run?.includes("npm run atlas:deploy --"));
    expect(build).toBeGreaterThan(-1);
    expect(send).toBe(steps.length - 1);
    expect(send).toBeGreaterThan(build);
    expect(steps[send].if).toBeUndefined();
    expect(read("deploy-private.yml")).not.toMatch(/continue-on-error|always\(\)|failure\(\)/);
  });

  it("gives the token to the last step only, and puts no input into a script", () => {
    const withSecrets = steps.filter((s) => JSON.stringify(s).includes("secrets."));
    expect(withSecrets).toEqual([steps[steps.length - 1]]);
    expect(wf.jobs.site.env).toBeUndefined();
    for (const s of steps) expect(s.run ?? "").not.toContain("${{");
  });
});

describe("publish-atlas.yml", () => {
  it("refuses hosting: private before it builds, whatever the repo is", () => {
    const steps = load("publish-atlas.yml").jobs.build.steps;
    const guard = steps.findIndex((s) => s.name === "Refuse private hosting on GitHub Pages");
    const build = steps.findIndex((s) =>
      /\bnpm run atlas:(build:player|publish)\b/.test(s.run ?? ""),
    );
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(build);
    expect(steps[guard].if).toBeUndefined();
    expect(steps[guard].run).toMatch(/\[ "\$hosting" = "private" \]; then[\s\S]*exit 1/);
    expect(JSON.stringify(steps[guard])).not.toContain("REPO_PRIVATE");
  });
});
